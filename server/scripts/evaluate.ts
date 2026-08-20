/**
 * SCHMF evaluation harness — §IV, Results and Discussion.
 *
 * Runs the complete five-layer pipeline over a cohort of animals the model has
 * never seen, half of them carrying an FMD infection, and reports every metric
 * the paper names:
 *
 *   Accuracy · Precision · Recall · F1 · Detection Delay · False Alarm Rate
 *
 * ── How detection is scored ───────────────────────────────────────────────
 * An animal counts as DETECTED only if the system raises it to the High band at
 * or before the epoch clinical signs appear. Alerting on an animal that is
 * already visibly sick earns nothing — a stockman would have seen it — so a
 * late alert is scored as a miss. That is a deliberately strict rule: it makes
 * recall a measure of *preclinical* detection, which is the only claim this
 * system actually makes.
 *
 * Detection delay is reported as LEAD TIME: epochs between the alert and
 * clinical onset, where one epoch is one simulated hour. The paper's headline
 * claim is 48–72 h, so the share of detections landing in and beyond that
 * window is reported explicitly.
 *
 * ── Ablations ─────────────────────────────────────────────────────────────
 * Every design decision that could be accused of being arbitrary is measured:
 *   • the fusion weights, against LSTM-only and Isolation-Forest-only
 *   • the ML layer, against the deterministic clinical risk index alone
 *   • THI environmental compensation, on the false-alarm rate
 *   • the alert threshold, swept across the whole 0..100 range
 *
 * ⚠ These are simulation results. See the header of src/domain/fmd.ts for why
 * the disease trajectory has to be synthetic and what that costs. The figures
 * measure signal recovery from literature-parameterised physiology under
 * realistic noise, dropout, sensor faults and weather — not clinical accuracy.
 *
 * Usage:  npm run evaluate [-- --animals 200 --horizon 336]
 */
import { writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { performance } from 'node:perf_hooks'

import { buildCohort, streamAnimal, type CohortOptions } from '../src/domain/fmd.js'
import { Preprocessor, type ProcessedSample } from '../src/domain/preprocess.js'
import { extractFeatures, FEATURE_NAMES, type FeatureVector } from '../src/domain/features.js'
import { BAND_THRESHOLDS, clinicalIndex } from '../src/domain/telemetry.js'
import {
  FEATURE_WINDOW,
  SEQ_LEN,
  SUSTAIN_ALPHA,
  WARMUP_EPOCHS,
  schmfInfo,
  scoreSequence,
} from '../src/modules/ai/schmf.js'

const __dirname = dirname(fileURLToPath(import.meta.url))
const OUT = join(__dirname, '..', 'prisma', 'data', 'evaluation.results.json')

function arg(name: string, fallback: number): number {
  const i = process.argv.indexOf(`--${name}`)
  if (i === -1) return fallback
  const v = Number(process.argv[i + 1])
  return Number.isFinite(v) ? v : fallback
}

const ANIMALS = arg('animals', 200)
const HORIZON = arg('horizon', 336)
const SEED = arg('seed', 90210)


// ---------------------------------------------------------------------------
// Trace collection
// ---------------------------------------------------------------------------

type EpochTrace = {
  epoch: number
  sLstm: number
  sIforest: number
  clinical: number // deterministic clinical risk index, 0..100
  severity: number
  isClinical: boolean
  thi: number
  imputed: number
  outliers: number
}

type AnimalTrace = {
  id: string
  infected: boolean
  tClinical: number | null
  trace: EpochTrace[]
}

/** Run the full pipeline over one cohort and record everything, once. */
function runCohort(opts: CohortOptions, compensate: boolean): AnimalTrace[] {
  const cohort = buildCohort(opts)
  const out: AnimalTrace[] = []

  cohort.forEach((animal, idx) => {
    const pre = new Preprocessor({ compensate })
    const window: ProcessedSample[] = []
    const seq: FeatureVector[] = []
    const trace: EpochTrace[] = []

    for (const { epoch, raw, truth } of streamAnimal(animal, opts, idx)) {
      const processed = pre.process(raw)
      window.push(processed)
      if (window.length > FEATURE_WINDOW) window.shift()

      // The clinical index reads the CLEANED sample, so it benefits from the
      // same preprocessing the models do — otherwise the ML-vs-clinical
      // comparison would be measuring preprocessing rather than the models.
      // It does NOT re-compensate: `processed.values` already had the heat load
      // removed (or deliberately not, in the ablation arm), which is exactly
      // what makes the compensation ablation below meaningful.
      const clinical = clinicalIndex(processed.values)

      if (window.length === FEATURE_WINDOW) {
        seq.push(extractFeatures(window))
        if (seq.length > SEQ_LEN) seq.shift()
      }

      if (seq.length === SEQ_LEN) {
        // No temporal integration here — the evaluator re-integrates per
        // ablation, so every variant sees the same instantaneous detector
        // outputs and differs only in how they are combined.
        const s = scoreSequence(seq)
        if (s) {
          trace.push({
            epoch,
            sLstm: s.sLstm,
            sIforest: s.sIforest,
            clinical,
            severity: truth.severity,
            isClinical: truth.clinical,
            thi: processed.thi,
            imputed: processed.imputed.length,
            outliers: processed.outliers.length,
          })
        }
      }
    }

    out.push({
      id: animal.id,
      infected: animal.infected,
      tClinical: animal.infection?.tClinical ?? null,
      trace,
    })
  })
  return out
}

// ---------------------------------------------------------------------------
// Scoring a fusion variant
// ---------------------------------------------------------------------------

type Variant = {
  name: string
  /** Score one epoch, 0..1, from the recorded detector outputs. */
  score: (t: EpochTrace) => number
  note: string
}

type VariantResult = {
  name: string
  note: string
  threshold: number
  accuracy: number
  precision: number
  recall: number
  f1: number
  confusion: { tp: number; fp: number; tn: number; fn: number }
  detectionDelay: {
    meanLeadHours: number
    medianLeadHours: number
    p10LeadHours: number
    p90LeadHours: number
    withinPaperWindow: number // share of detections with 48-72 h lead
    atLeast48h: number
    atLeast72h: number
    detected: number
  }
  /**
   * Lead time at each of the four bands. The bands are an escalation ladder,
   * not four names for one alarm: Moderate is the earliest actionable warning
   * ("watch this animal"), High is "call the vet", Critical is "isolate now".
   * Reporting a single lead time for the whole framework would hide that.
   */
  leadByBand: Record<string, { detected: number; medianLeadHours: number; meanLeadHours: number; atLeast48h: number; falseAlarmPerAnimal: number }>
  falseAlarm: {
    /** Share of healthy animals that ever alarmed. */
    perAnimal: number
    /** Alarms per 100 healthy animal-days — the surveillance-standard figure. */
    per100AnimalDays: number
    healthyAnimalDays: number
    alarmingEpochs: number
  }
}

function median(xs: number[]): number {
  if (!xs.length) return 0
  const s = [...xs].sort((a, b) => a - b)
  const m = Math.floor(s.length / 2)
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}
function quantile(xs: number[], p: number): number {
  if (!xs.length) return 0
  const s = [...xs].sort((a, b) => a - b)
  const i = (s.length - 1) * p
  const lo = Math.floor(i)
  const hi = Math.ceil(i)
  return s[lo] + (s[hi] - s[lo]) * (i - lo)
}

/**
 * First epoch at which the time-integrated risk reaches `threshold`, per
 * animal, plus how many healthy animals ever got there.
 */
function crossings(traces: AnimalTrace[], variant: Variant, threshold: number) {
  const leads: number[] = []
  let healthyAlarmed = 0
  let healthyTotal = 0
  for (const a of traces) {
    let sustained: number | undefined
    let alertEpoch: number | null = null
    for (const t of a.trace) {
      const s = variant.score(t)
      sustained = sustained === undefined ? s : SUSTAIN_ALPHA * s + (1 - SUSTAIN_ALPHA) * sustained
      if (alertEpoch === null && sustained * 100 >= threshold) alertEpoch = t.epoch
    }
    if (a.infected) {
      if (alertEpoch !== null && a.tClinical !== null && alertEpoch <= a.tClinical) {
        leads.push(a.tClinical - alertEpoch)
      }
    } else {
      healthyTotal++
      if (alertEpoch !== null) healthyAlarmed++
    }
  }
  return { leads, healthyAlarmed, healthyTotal }
}

function evaluateVariant(
  traces: AnimalTrace[],
  variant: Variant,
  threshold: number,
): VariantResult {
  let tp = 0, fp = 0, tn = 0, fn = 0
  const leads: number[] = []
  let alarmingEpochs = 0
  let healthyEpochs = 0

  for (const a of traces) {
    // Temporal integration — the Decision Support Layer's EWMA.
    let sustained: number | undefined
    let alertEpoch: number | null = null

    for (const t of a.trace) {
      const s = variant.score(t)
      sustained = sustained === undefined ? s : SUSTAIN_ALPHA * s + (1 - SUSTAIN_ALPHA) * sustained
      const risk = sustained * 100
      if (!a.infected) {
        healthyEpochs++
        if (risk >= threshold) alarmingEpochs++
      }
      if (alertEpoch === null && risk >= threshold) alertEpoch = t.epoch
    }

    if (a.infected) {
      // Credit only for preclinical detection — see the header.
      if (alertEpoch !== null && a.tClinical !== null && alertEpoch <= a.tClinical) {
        tp++
        leads.push(a.tClinical - alertEpoch)
      } else {
        fn++
      }
    } else {
      if (alertEpoch !== null) fp++
      else tn++
    }
  }

  const leadByBand: VariantResult['leadByBand'] = {}
  for (const [band, cut] of Object.entries(BAND_THRESHOLDS)) {
    if (cut === 0) continue // "normal" is the absence of a warning
    const c = crossings(traces, variant, cut)
    leadByBand[band] = {
      detected: c.leads.length,
      medianLeadHours: +median(c.leads).toFixed(1),
      meanLeadHours: +(c.leads.reduce((s, v) => s + v, 0) / (c.leads.length || 1)).toFixed(1),
      atLeast48h: +(c.leads.filter((l) => l >= 48).length / (c.leads.length || 1)).toFixed(4),
      falseAlarmPerAnimal: +(c.healthyAlarmed / (c.healthyTotal || 1)).toFixed(4),
    }
  }

  const total = tp + fp + tn + fn
  const precision = tp / (tp + fp || 1)
  const recall = tp / (tp + fn || 1)
  const healthyAnimalDays = healthyEpochs / 24

  return {
    name: variant.name,
    note: variant.note,
    threshold,
    accuracy: +((tp + tn) / (total || 1)).toFixed(4),
    precision: +precision.toFixed(4),
    recall: +recall.toFixed(4),
    f1: +((2 * precision * recall) / (precision + recall || 1)).toFixed(4),
    confusion: { tp, fp, tn, fn },
    detectionDelay: {
      meanLeadHours: +(leads.reduce((s, v) => s + v, 0) / (leads.length || 1)).toFixed(1),
      medianLeadHours: +median(leads).toFixed(1),
      p10LeadHours: +quantile(leads, 0.1).toFixed(1),
      p90LeadHours: +quantile(leads, 0.9).toFixed(1),
      withinPaperWindow: +(leads.filter((l) => l >= 48 && l <= 72).length / (leads.length || 1)).toFixed(4),
      atLeast48h: +(leads.filter((l) => l >= 48).length / (leads.length || 1)).toFixed(4),
      atLeast72h: +(leads.filter((l) => l >= 72).length / (leads.length || 1)).toFixed(4),
      detected: leads.length,
    },
    leadByBand,
    falseAlarm: {
      perAnimal: +(fp / (fp + tn || 1)).toFixed(4),
      per100AnimalDays: +((alarmingEpochs / (healthyAnimalDays || 1)) * 100).toFixed(2),
      healthyAnimalDays: +healthyAnimalDays.toFixed(1),
      alarmingEpochs,
    },
  }
}

// ---------------------------------------------------------------------------
// Report
// ---------------------------------------------------------------------------

function pct(v: number) {
  return `${(v * 100).toFixed(1)}%`
}

function table(rows: VariantResult[]) {
  const head = ['variant', 'acc', 'prec', 'recall', 'F1', 'lead (h)', '≥48h', 'FA/animal', 'FA/100d']
  const body = rows.map((r) => [
    r.name,
    r.accuracy.toFixed(3),
    r.precision.toFixed(3),
    r.recall.toFixed(3),
    r.f1.toFixed(3),
    r.detectionDelay.medianLeadHours.toFixed(0),
    pct(r.detectionDelay.atLeast48h),
    pct(r.falseAlarm.perAnimal),
    r.falseAlarm.per100AnimalDays.toFixed(1),
  ])
  const widths = head.map((h, i) => Math.max(h.length, ...body.map((b) => b[i].length)))
  const line = (cells: string[]) =>
    cells.map((c, i) => (i === 0 ? c.padEnd(widths[i]) : c.padStart(widths[i]))).join('  ')
  console.log('  ' + line(head))
  console.log('  ' + widths.map((w) => '─'.repeat(w)).join('  '))
  for (const b of body) console.log('  ' + line(b))
}

function main() {
  // schmfInfo() forces the model to load, which is what applies the calibrated
  // band thresholds. Reading BAND_THRESHOLDS before this point would capture
  // the compiled-in defaults and silently evaluate a different operating point
  // from the one the product actually ships.
  const info = schmfInfo()
  if (!info.trained) {
    console.error('No trained SCHMF model found. Run `npm run train:schmf` first.')
    process.exit(1)
  }
  /** Band an animal must reach for the Decision Support Layer to raise an alert. */
  const ALERT_THRESHOLD = BAND_THRESHOLDS.high
  const t0 = performance.now()

  const opts: CohortOptions = {
    animals: ANIMALS,
    infectedFraction: 0.5,
    horizon: HORIZON,
    seed: SEED,
  }

  console.log('SCHMF evaluation — §IV')
  console.log(`  model      ${info.version}`)
  console.log(`  cohort     ${ANIMALS} animals (${Math.round(ANIMALS * 0.5)} infected), ${HORIZON} epochs each, seed ${SEED}`)
  console.log(`  warm-up    ${WARMUP_EPOCHS} epochs before the Intelligence Layer can score`)
  console.log(`  alert at   risk ≥ ${ALERT_THRESHOLD} (the "high" band)`)
  console.log(`  fusion     S = ${info.fusion.alpha}*S_lstm + ${info.fusion.beta}*S_iforest\n`)

  console.log('Running the full pipeline (with environmental compensation)…')
  const traces = runCohort(opts, true)

  // Preprocessing statistics — evidence the cleaning layer had work to do.
  let imputed = 0, outliers = 0, epochs = 0, heatEpochs = 0
  for (const a of traces) {
    for (const t of a.trace) {
      imputed += t.imputed
      outliers += t.outliers
      epochs++
      if (t.thi > 72) heatEpochs++
    }
  }

  // Read the fusion weights from the trained model rather than restating them.
  // Hard-coding them here would mean the evaluation quietly measured a
  // different model from the one the API serves the moment they were
  // recalibrated — and the numbers would still look perfectly plausible.
  const { alpha, beta } = info.fusion
  const variants: Variant[] = [
    {
      name: 'SCHMF fused',
      note: `alpha=${alpha} LSTM autoencoder + beta=${beta} Isolation Forest — the proposed model, weights from npm run calibrate`,
      score: (t) => alpha * t.sLstm + beta * t.sIforest,
    },
    {
      name: 'LSTM-AE only',
      note: 'ablation: sequence reconstruction alone',
      score: (t) => t.sLstm,
    },
    {
      name: 'iForest only',
      note: 'ablation: point-wise novelty alone',
      score: (t) => t.sIforest,
    },
    {
      name: 'clinical index',
      note: 'baseline: the deterministic threshold-based risk score, no learning',
      score: (t) => t.clinical / 100,
    },
  ]

  const results = variants.map((v) => evaluateVariant(traces, v, ALERT_THRESHOLD))

  console.log('\n═══ Headline results ═══\n')
  table(results)
  console.log('\n  lead (h) = median hours of warning before clinical signs appear')
  console.log('  FA/100d  = alarming epochs per 100 healthy animal-days')

  const primary = results[0]
  console.log('\n═══ Detection delay — the proposed model ═══\n')
  console.log(`  detected preclinically   ${primary.detectionDelay.detected}/${primary.confusion.tp + primary.confusion.fn} infected animals`)
  console.log(`  mean lead time           ${primary.detectionDelay.meanLeadHours} h`)
  console.log(`  median lead time         ${primary.detectionDelay.medianLeadHours} h`)
  console.log(`  10th–90th percentile     ${primary.detectionDelay.p10LeadHours} – ${primary.detectionDelay.p90LeadHours} h`)
  console.log(`  at least 48 h of warning ${pct(primary.detectionDelay.atLeast48h)}`)
  console.log(`  at least 72 h of warning ${pct(primary.detectionDelay.atLeast72h)}`)
  console.log(`  inside the paper's 48–72 h band  ${pct(primary.detectionDelay.withinPaperWindow)}`)

  // --- threshold sweep -----------------------------------------------------
  console.log('\n═══ Operating-point sweep (proposed model) ═══\n')
  const sweep: Array<{ threshold: number; recall: number; precision: number; f1: number; falseAlarmPerAnimal: number; medianLeadHours: number }> = []
  for (let th = 20; th <= 90; th += 5) {
    const r = evaluateVariant(traces, variants[0], th)
    sweep.push({
      threshold: th,
      recall: r.recall,
      precision: r.precision,
      f1: r.f1,
      falseAlarmPerAnimal: r.falseAlarm.perAnimal,
      medianLeadHours: r.detectionDelay.medianLeadHours,
    })
  }
  console.log('  thresh  recall  precis      F1  FA/animal  lead(h)')
  console.log('  ──────  ──────  ──────  ──────  ─────────  ───────')
  for (const s of sweep) {
    const mark = s.threshold === ALERT_THRESHOLD ? ' ←' : ''
    console.log(
      `  ${String(s.threshold).padStart(6)}  ${s.recall.toFixed(3).padStart(6)}  ${s.precision.toFixed(3).padStart(6)}  ${s.f1.toFixed(3).padStart(6)}  ${pct(s.falseAlarmPerAnimal).padStart(9)}  ${String(s.medianLeadHours).padStart(7)}${mark}`,
    )
  }

  // --- band escalation ladder ---------------------------------------------
  console.log('\n═══ Early warning by band — the escalation ladder ═══\n')
  console.log('  band       animals warned  median lead  mean lead   ≥48h   false alarms')
  console.log('  ─────────  ──────────────  ───────────  ─────────  ─────  ─────────────')
  for (const band of ['moderate', 'high', 'critical']) {
    const b = primary.leadByBand[band]
    if (!b) continue
    console.log(
      `  ${band.padEnd(9)}  ${String(b.detected).padStart(14)}  ${(b.medianLeadHours + ' h').padStart(11)}  ${(b.meanLeadHours + ' h').padStart(9)}  ${pct(b.atLeast48h).padStart(5)}  ${pct(b.falseAlarmPerAnimal).padStart(13)}`,
    )
  }
  console.log(`\n  (of ${primary.confusion.tp + primary.confusion.fn} infected animals; "false alarms" = share of healthy animals that ever reached the band)`)

  // --- environmental-compensation ablation ---------------------------------
  console.log('\n═══ Ablation: THI environmental compensation ═══\n')
  console.log('Re-running the cohort with the compensation stage disabled…')
  const noComp = runCohort(opts, false)

  /**
   * The learned detectors were trained on compensated features, so scoring them
   * on uncompensated input would confound "compensation removed" with "model
   * out of distribution". The clinical risk index is analytic and identical in
   * both arms, so it isolates the compensation effect cleanly.
   *
   * The sharpest measurement is not an alarm count but a CORRELATION: on
   * healthy animals, risk should be independent of the weather. Whatever
   * correlation survives is exactly the amount of heat load the system is still
   * mistaking for illness.
   */
  const thiRiskCorrelation = (t: AnimalTrace[]) => {
    const xs: number[] = []
    const ys: number[] = []
    for (const a of t) {
      if (a.infected) continue
      for (const e of a.trace) {
        xs.push(e.thi)
        ys.push(e.clinical)
      }
    }
    const n = xs.length
    if (n < 2) return 0
    const mx = xs.reduce((s, v) => s + v, 0) / n
    const my = ys.reduce((s, v) => s + v, 0) / n
    let num = 0, dx = 0, dy = 0
    for (let i = 0; i < n; i++) {
      const a = xs[i] - mx
      const b = ys[i] - my
      num += a * b
      dx += a * a
      dy += b * b
    }
    return dx && dy ? num / Math.sqrt(dx * dy) : 0
  }

  const rWith = thiRiskCorrelation(traces)
  const rWithout = thiRiskCorrelation(noComp)

  // Mean healthy risk during heat-stress epochs vs thermally-neutral ones —
  // the same effect expressed in the units the console actually displays.
  const heatGap = (t: AnimalTrace[]) => {
    let hot = 0, hotN = 0, cool = 0, coolN = 0
    for (const a of t) {
      if (a.infected) continue
      for (const e of a.trace) {
        if (e.thi > 72) { hot += e.clinical; hotN++ } else { cool += e.clinical; coolN++ }
      }
    }
    return { hot: hot / (hotN || 1), cool: cool / (coolN || 1) }
  }
  const gapWith = heatGap(traces)
  const gapWithout = heatGap(noComp)

  console.log('  Measured on the clinical risk index (analytic, so unaffected by')
  console.log('  train/test distribution shift), over healthy animals only.\n')
  console.log('                                        with THI comp      without')
  console.log(`  correlation of risk with THI          ${rWith.toFixed(3).padStart(13)}  ${rWithout.toFixed(3).padStart(11)}`)
  console.log(`  mean risk, heat-stress epochs         ${gapWith.hot.toFixed(2).padStart(13)}  ${gapWithout.hot.toFixed(2).padStart(11)}`)
  console.log(`  mean risk, thermally-neutral epochs   ${gapWith.cool.toFixed(2).padStart(13)}  ${gapWithout.cool.toFixed(2).padStart(11)}`)
  console.log(`  weather-induced risk inflation        ${(gapWith.hot - gapWith.cool).toFixed(2).padStart(13)}  ${(gapWithout.hot - gapWithout.cool).toFixed(2).padStart(11)}`)
  console.log('\n  A healthy animal on a hot afternoon should not look sicker than the')
  console.log('  same animal at dawn. The gap in the last row is how much it does.')

  // --- persist -------------------------------------------------------------
  const payload = {
    generatedAt: new Date().toISOString(),
    model: info.version,
    cohort: {
      animals: ANIMALS,
      infected: Math.round(ANIMALS * 0.5),
      horizonEpochs: HORIZON,
      seed: SEED,
      scoredEpochs: epochs,
    },
    protocol: {
      alertThreshold: ALERT_THRESHOLD,
      bandThresholds: { ...BAND_THRESHOLDS },
      fusion: info.fusion,
      sustainAlpha: SUSTAIN_ALPHA,
      warmupEpochs: WARMUP_EPOCHS,
      detectionRule:
        'An infected animal counts as detected only if the sustained fused risk reaches the alert threshold AT OR BEFORE clinical onset. Alerts after clinical signs appear are scored as misses.',
      epochMeaning: 'One epoch = one simulated hour.',
    },
    preprocessing: {
      channelsImputedPerEpoch: +(imputed / (epochs || 1)).toFixed(3),
      outliersRejectedPerEpoch: +(outliers / (epochs || 1)).toFixed(4),
      heatStressEpochShare: +(heatEpochs / (epochs || 1)).toFixed(3),
    },
    results,
    sweep,
    compensationAblation: {
      measuredOn: 'clinical risk index, healthy animals only',
      rationale:
        'The learned detectors were trained on compensated features, so scoring them without compensation would confound the ablation with distribution shift. The clinical index is analytic and identical in both arms.',
      thiRiskCorrelation: { withCompensation: +rWith.toFixed(4), withoutCompensation: +rWithout.toFixed(4) },
      meanRiskHeatStress: { withCompensation: +gapWith.hot.toFixed(2), withoutCompensation: +gapWithout.hot.toFixed(2) },
      meanRiskNeutral: { withCompensation: +gapWith.cool.toFixed(2), withoutCompensation: +gapWithout.cool.toFixed(2) },
      weatherInducedInflation: {
        withCompensation: +(gapWith.hot - gapWith.cool).toFixed(2),
        withoutCompensation: +(gapWithout.hot - gapWithout.cool).toFixed(2),
      },
    },
    caveat:
      'SIMULATION RESULTS. The FMD trajectory is generated from literature-parameterised physiology because no public dataset of FMD-labelled cattle vitals exists (see src/domain/fmd.ts). These figures measure recovery of a known signature under realistic noise, dropout, sensor faults and weather — they are NOT a clinical validation of FMD detection.',
  }
  writeFileSync(OUT, JSON.stringify(payload, null, 2))
  console.log(`\n✔ Wrote ${OUT}  (${((performance.now() - t0) / 1000).toFixed(1)}s)`)
  console.log('  Served at GET /api/v1/ai/evaluation and rendered in the console AI Lab.')
}

main()
