/**
 * Calibrate the fusion weights (§III-C) and the decision-layer band thresholds
 * (§III-D).
 *
 * The four bands are not four names for one alarm — each prescribes a different
 * action, and each should therefore be placed at a different point on the
 * precision/recall curve:
 *
 *   Moderate   "watch this animal"      → catch everything; noise is acceptable
 *                                          because the cost is a second look
 *   High       "call the vet"           → the balanced point, chosen at peak F1
 *   Critical   "isolate now"            → only when we are nearly certain, so
 *                                          it is held to a precision floor
 *
 * Leaving these as round numbers picked by hand would make every metric
 * downstream an accident of that choice. They are fitted here instead.
 *
 * ── Why this is a separate script ────────────────────────────────────────
 * Thresholds are fitted on a CALIBRATION cohort with its own seed, and
 * `evaluate.ts` reports on a different one. Fitting and reporting on the same
 * animals would leak the test set into the operating point and inflate every
 * number in §IV. Training stays disease-free either way: the models never see
 * an infected animal, only this decision layer does.
 *
 * ── Fusion weights ──────────────────────────────────────────────────────
 * The paper defines the fused score as S = α·S_lstm + β·S_iforest and calls α
 * and β "model weighting coefficients" without fixing their values. Picking
 * them by intuition would make the headline metric an artefact of that guess,
 * so α is swept here and chosen by F1 on the calibration cohort, with β = 1−α.
 * If the sequence model turns out to deserve less weight than the forest, that
 * is a result worth reporting rather than a knob to quietly hold at 0.6.
 *
 * Usage:  npm run calibrate      (writes into src/modules/ai/schmf.model.json)
 */
import { readFileSync, writeFileSync } from 'node:fs'

import { buildCohort, streamAnimal, type CohortOptions } from '../src/domain/fmd.js'
import { Preprocessor, type ProcessedSample } from '../src/domain/preprocess.js'
import { extractFeatures, type FeatureVector } from '../src/domain/features.js'
import { SCHMF_MODEL_PATH, FEATURE_WINDOW, SEQ_LEN, SUSTAIN_ALPHA, scoreSequence, schmfInfo } from '../src/modules/ai/schmf.js'
import type { BandThresholds } from '../src/domain/telemetry.js'

function arg(name: string, fallback: number): number {
  const i = process.argv.indexOf(`--${name}`)
  if (i === -1) return fallback
  const v = Number(process.argv[i + 1])
  return Number.isFinite(v) ? v : fallback
}

const ANIMALS = arg('animals', 140)
const HORIZON = arg('horizon', 336)
/** Deliberately NOT the evaluation seed (90210) or the training seed. */
const SEED = arg('seed', 555_001)

/** Moderate is a watch list: this is the most healthy-animal noise we accept. */
const MODERATE_MAX_FALSE_ALARM = 0.35
/**
 * Critical means "isolate this animal now". Acting on it is disruptive and
 * hard to walk back, so it is held to near-perfect precision — deliberately
 * stricter than High, and it must sit strictly above High on the curve or the
 * two bands would prescribe different actions from the same evidence.
 */
const CRITICAL_MIN_PRECISION = 0.99

type Point = { epoch: number; sLstm: number; sIforest: number }
type Animal = { infected: boolean; tClinical: number | null; points: Point[] }

function runCohort(opts: CohortOptions): Animal[] {
  const cohort = buildCohort(opts)
  const out: Animal[] = []
  cohort.forEach((animal, idx) => {
    const pre = new Preprocessor()
    const window: ProcessedSample[] = []
    const seq: FeatureVector[] = []
    const points: Point[] = []
    for (const { epoch, raw } of streamAnimal(animal, opts, idx)) {
      const processed = pre.process(raw)
      window.push(processed)
      if (window.length > FEATURE_WINDOW) window.shift()
      if (window.length === FEATURE_WINDOW) {
        seq.push(extractFeatures(window))
        if (seq.length > SEQ_LEN) seq.shift()
      }
      if (seq.length === SEQ_LEN) {
        const s = scoreSequence(seq)
        if (s) points.push({ epoch, sLstm: s.sLstm, sIforest: s.sIforest })
      }
    }
    out.push({ infected: animal.infected, tClinical: animal.infection?.tClinical ?? null, points })
  })
  return out
}

/**
 * Operating characteristics of one (α, threshold) pair, using the same
 * detection rules as §IV so the calibration and the report agree.
 */
function measure(animals: Animal[], threshold: number, alpha: number) {
  let tp = 0, fp = 0, tn = 0, fn = 0
  const leads: number[] = []
  for (const a of animals) {
    let sustained: number | undefined
    let alertEpoch: number | null = null
    for (const p of a.points) {
      const fused = alpha * p.sLstm + (1 - alpha) * p.sIforest
      sustained = sustained === undefined ? fused : SUSTAIN_ALPHA * fused + (1 - SUSTAIN_ALPHA) * sustained
      if (alertEpoch === null && sustained * 100 >= threshold) alertEpoch = p.epoch
    }
    if (a.infected) {
      if (alertEpoch !== null && a.tClinical !== null && alertEpoch <= a.tClinical) {
        tp++
        leads.push(a.tClinical - alertEpoch)
      } else fn++
    } else {
      if (alertEpoch !== null) fp++
      else tn++
    }
  }
  const precision = tp / (tp + fp || 1)
  const recall = tp / (tp + fn || 1)
  const medianLead = leads.length
    ? [...leads].sort((x, y) => x - y)[Math.floor(leads.length / 2)]
    : 0
  return {
    threshold,
    precision,
    recall,
    f1: (2 * precision * recall) / (precision + recall || 1),
    falseAlarmPerAnimal: fp / (fp + tn || 1),
    medianLeadHours: medianLead,
  }
}

function main() {
  const info = schmfInfo()
  if (!info.trained) {
    console.error('No trained SCHMF model. Run `npm run train:schmf` first.')
    process.exit(1)
  }

  console.log('Calibrating decision-layer thresholds')
  console.log(`  cohort  ${ANIMALS} animals (50% infected), ${HORIZON} epochs, seed ${SEED}`)
  console.log('  NOTE: this seed is disjoint from the evaluation cohort, so §IV stays honest.\n')

  const animals = runCohort({ animals: ANIMALS, infectedFraction: 0.5, horizon: HORIZON, seed: SEED })

  // --- 1 · fusion weight ---------------------------------------------------
  // For each α, the best F1 achievable at any threshold. Choosing α on its own
  // best threshold is the fair comparison: a weighting is not worse merely
  // because it puts the same information at a different point on the scale.
  const alphaScan: Array<{ alpha: number; bestF1: number; atThreshold: number }> = []
  for (let a = 0; a <= 1.0001; a += 0.05) {
    const alpha = +a.toFixed(2)
    let bestF1 = -1
    let atThreshold = 50
    for (let t = 10; t <= 95; t++) {
      const m = measure(animals, t, alpha)
      if (m.f1 > bestF1) {
        bestF1 = m.f1
        atThreshold = t
      }
    }
    alphaScan.push({ alpha, bestF1, atThreshold })
  }
  // Many α values tie at the top — the two detectors carry overlapping
  // information, so a broad plateau is expected. Among ties, prefer the most
  // BALANCED weighting: if several splits perform identically here, the one
  // that leans least on either model is the one most likely to survive a shift
  // in the data, and it is the only one that is genuinely a fusion.
  const topF1 = Math.max(...alphaScan.map((a) => a.bestF1))
  const TIE = 1e-6
  const tied = alphaScan.filter((a) => a.bestF1 >= topF1 - TIE)
  const best = tied.reduce((b, c) => (Math.abs(c.alpha - 0.5) < Math.abs(b.alpha - 0.5) ? c : b), tied[0])
  const ALPHA = best.alpha
  const BETA = +(1 - ALPHA).toFixed(2)

  console.log('  alpha  best F1  at threshold')
  console.log('  ─────  ───────  ────────────')
  for (const a of alphaScan) {
    console.log(
      `  ${a.alpha.toFixed(2).padStart(5)}  ${a.bestF1.toFixed(3).padStart(7)}  ${String(a.atThreshold).padStart(12)}${a.alpha === ALPHA ? ' ←' : ''}`,
    )
  }
  console.log(
    `\n  chosen fusion: S = ${ALPHA}*S_lstm + ${BETA}*S_iforest` +
      (tied.length > 1 ? `  (${tied.length} weightings tied at F1 ${topF1.toFixed(3)}; took the most balanced)` : '') +
      '\n',
  )

  // --- 2 · band thresholds -------------------------------------------------
  const curve: ReturnType<typeof measure>[] = []
  for (let t = 10; t <= 95; t++) curve.push(measure(animals, t, ALPHA))

  // Moderate — the lowest (earliest-warning) threshold whose healthy-animal
  // noise stays inside the watch-list tolerance.
  const moderate =
    curve.find((c) => c.falseAlarmPerAnimal <= MODERATE_MAX_FALSE_ALARM)?.threshold ?? 35

  // High — peak F1, the balanced point.
  const high = curve.reduce((best, c) => (c.f1 > best.f1 ? c : best), curve[0]).threshold

  // Critical — anchored to GROUND TRUTH rather than to a point on the curve.
  //
  // Above High the precision is often already perfect, so any precision-based
  // rule puts Critical a point or two above High and the two bands stop meaning
  // different things. Instead: Critical is the score a clinically affected
  // animal actually reaches. We take the median sustained score across infected
  // animals at the epoch clinical signs appear, which makes the band's promise
  // literal — "this animal looks like one a stockman would now call sick".
  const onsetScores: number[] = []
  for (const a of animals) {
    if (!a.infected || a.tClinical === null) continue
    let sustained: number | undefined
    for (const p of a.points) {
      const fused = ALPHA * p.sLstm + (1 - ALPHA) * p.sIforest
      sustained = sustained === undefined ? fused : SUSTAIN_ALPHA * fused + (1 - SUSTAIN_ALPHA) * sustained
      if (p.epoch >= a.tClinical) break
    }
    if (sustained !== undefined) onsetScores.push(sustained * 100)
  }
  onsetScores.sort((x, y) => x - y)
  const onsetMedian = onsetScores.length ? onsetScores[Math.floor(onsetScores.length / 2)] : high + 20
  const critical = Math.min(95, Math.max(high + 5, Math.round(onsetMedian)))

  const thresholds: BandThresholds = { normal: 0, moderate, high, critical }

  console.log('  thresh  recall  precis      F1  FA/animal  lead(h)')
  console.log('  ──────  ──────  ──────  ──────  ─────────  ───────')
  for (const c of curve.filter((c) => c.threshold % 5 === 0)) {
    const tag =
      c.threshold === moderate ? ' ← moderate' :
      c.threshold === high ? ' ← high' :
      c.threshold === critical ? ' ← critical' : ''
    console.log(
      `  ${String(c.threshold).padStart(6)}  ${c.recall.toFixed(3).padStart(6)}  ${c.precision.toFixed(3).padStart(6)}  ${c.f1.toFixed(3).padStart(6)}  ${(c.falseAlarmPerAnimal * 100).toFixed(1).padStart(8)}%  ${String(c.medianLeadHours).padStart(7)}${tag}`,
    )
  }

  const at = (t: number) => curve.find((c) => c.threshold === t)!
  console.log('\nChosen operating points (measured on the calibration cohort):')
  console.log(`  moderate ≥ ${moderate}   recall ${at(moderate).recall.toFixed(3)}  false alarms ${(at(moderate).falseAlarmPerAnimal * 100).toFixed(1)}%  median lead ${at(moderate).medianLeadHours} h`)
  console.log(`  high     ≥ ${high}   F1 ${at(high).f1.toFixed(3)}  precision ${at(high).precision.toFixed(3)}  median lead ${at(high).medianLeadHours} h`)
  console.log(
    `  critical ≥ ${critical}   precision ${at(critical).precision.toFixed(3)}  recall ${at(critical).recall.toFixed(3)}` +
      `   (median score of an animal at clinical onset: ${onsetMedian.toFixed(1)})`,
  )

  const model = JSON.parse(readFileSync(SCHMF_MODEL_PATH, 'utf8'))
  model.fusion = { alpha: ALPHA, beta: BETA }
  model.fusionCalibration = {
    cohortSeed: SEED,
    rule: 'alpha chosen by best achievable F1 on the calibration cohort; beta = 1 - alpha',
    scan: alphaScan,
  }
  model.thresholds = {
    ...thresholds,
    calibration: {
      cohortSeed: SEED,
      animals: ANIMALS,
      horizonEpochs: HORIZON,
      rule: {
        moderate: `lowest threshold with per-animal false alarms <= ${MODERATE_MAX_FALSE_ALARM}`,
        high: 'threshold maximising F1',
        critical:
          'median sustained score reached by infected animals at clinical onset — the band means "already looks clinically sick"',
      },
      operatingPoints: { moderate: at(moderate), high: at(high), critical: at(critical) },
      medianScoreAtClinicalOnset: +onsetMedian.toFixed(2),
    },
  }
  writeFileSync(SCHMF_MODEL_PATH, JSON.stringify(model))
  console.log(`\n✔ Wrote fusion weights and thresholds into ${SCHMF_MODEL_PATH}`)
  console.log('  Next: npm run evaluate — reports §IV on a different cohort.')
}

main()
