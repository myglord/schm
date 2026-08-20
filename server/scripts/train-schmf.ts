/**
 * Train the SCHMF Intelligence Layer (§III) — LSTM autoencoder + Isolation
 * Forest — and write `src/modules/ai/schmf.model.json`.
 *
 * Both detectors are trained on HEALTHY ANIMALS ONLY. That is the whole point
 * of an anomaly-detection framing: the model never sees a case of FMD, so it
 * cannot be accused of memorising the synthetic disease signature, and it
 * generalises to presentations the signature does not cover. The disease data
 * appears for the first time in `evaluate.ts`, at test time, exactly as an
 * unseen outbreak would.
 *
 * Pipeline, per animal:
 *   raw telemetry → Preprocessor (Kalman / THI / IQR / EWMA)
 *                 → FeatureWindow (8 engineered features)
 *                 → sequences of SEQ_LEN feature vectors
 *
 * Then: fit the standardiser, fit the Isolation Forest on single vectors, fit
 * the LSTM autoencoder on sequences, and calibrate both score distributions on
 * a HELD-OUT healthy cohort so the calibration is not fitted to its own
 * training data.
 *
 * Usage:  npm run train:schmf  [-- --animals 120 --epochs 20]
 */
import { writeFileSync } from 'node:fs'
import { performance } from 'node:perf_hooks'

import { buildCohort, streamAnimal, type CohortOptions } from '../src/domain/fmd.js'
import { Preprocessor } from '../src/domain/preprocess.js'
import { extractFeatures, FEATURE_NAMES, type FeatureVector } from '../src/domain/features.js'
import { trainIsolationForest, isolationScore } from '../src/modules/ai/iforest.js'
import { LstmAutoencoder, makeRng } from '../src/modules/ai/lstm.js'
import {
  FEATURE_WINDOW,
  HIDDEN,
  SCHMF_MODEL_PATH,
  SEQ_LEN,
  calibrate,
  standardise,
  type SchmfModel,
} from '../src/modules/ai/schmf.js'

// ---------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------

function arg(name: string, fallback: number): number {
  const i = process.argv.indexOf(`--${name}`)
  if (i === -1) return fallback
  const v = Number(process.argv[i + 1])
  return Number.isFinite(v) ? v : fallback
}

const TRAIN_ANIMALS = arg('animals', 120)
const CALIB_ANIMALS = arg('calib', 40)
const HORIZON = arg('horizon', 336) // 14 simulated days
const EPOCHS = arg('epochs', 22)
const BATCH = arg('batch', 32)
const LR = 0.012
/** Keep every Nth sequence — consecutive windows overlap by SEQ_LEN−1 and are
 *  near-duplicates, so thinning costs almost no information and a lot of time. */
const SEQ_STRIDE = arg('stride', 8)
const MAX_SEQUENCES = arg('maxseq', 3200)
const IFOREST_SAMPLES = 20_000

// ---------------------------------------------------------------------------
// Feature extraction over a healthy cohort
// ---------------------------------------------------------------------------

type Extracted = { vectors: FeatureVector[]; sequences: FeatureVector[][] }

function extractCohort(opts: CohortOptions, stride: number): Extracted {
  const cohort = buildCohort(opts)
  const vectors: FeatureVector[] = []
  const sequences: FeatureVector[][] = []

  cohort.forEach((animal, idx) => {
    const pre = new Preprocessor()
    const window: ReturnType<Preprocessor['process']>[] = []
    const seq: FeatureVector[] = []
    let n = 0

    for (const { raw } of streamAnimal(animal, opts, idx)) {
      const processed = pre.process(raw)
      window.push(processed)
      if (window.length > FEATURE_WINDOW) window.shift()
      if (window.length < FEATURE_WINDOW) continue

      const f = extractFeatures(window)
      vectors.push(f)
      seq.push(f)
      if (seq.length > SEQ_LEN) seq.shift()
      if (seq.length === SEQ_LEN && n % stride === 0) sequences.push(seq.map((v) => [...v]))
      n++
    }
  })
  return { vectors, sequences }
}

function fitStandardiser(vectors: FeatureVector[]) {
  const d = FEATURE_NAMES.length
  const mean = new Array(d).fill(0)
  const std = new Array(d).fill(0)
  for (const v of vectors) for (let k = 0; k < d; k++) mean[k] += v[k]
  for (let k = 0; k < d; k++) mean[k] /= vectors.length
  for (const v of vectors) for (let k = 0; k < d; k++) std[k] += (v[k] - mean[k]) ** 2
  for (let k = 0; k < d; k++) std[k] = Math.sqrt(std[k] / vectors.length) || 1
  return { mean, std }
}

function quantile(sorted: number[], p: number): number {
  const i = (sorted.length - 1) * p
  const lo = Math.floor(i)
  const hi = Math.ceil(i)
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (i - lo)
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

function main() {
  const t0 = performance.now()

  const trainOpts: CohortOptions = {
    animals: TRAIN_ANIMALS,
    infectedFraction: 0, // healthy only — see the header
    horizon: HORIZON,
    seed: 20260820,
  }
  const calibOpts: CohortOptions = { ...trainOpts, animals: CALIB_ANIMALS, seed: 77_777 }

  console.log(`Generating ${TRAIN_ANIMALS} healthy animals × ${HORIZON} epochs…`)
  const train = extractCohort(trainOpts, SEQ_STRIDE)
  console.log(`  ${train.vectors.length.toLocaleString()} feature vectors, ${train.sequences.length.toLocaleString()} sequences`)

  console.log(`Generating ${CALIB_ANIMALS} held-out healthy animals for calibration…`)
  const calib = extractCohort(calibOpts, SEQ_STRIDE)
  console.log(`  ${calib.vectors.length.toLocaleString()} feature vectors, ${calib.sequences.length.toLocaleString()} sequences`)

  // --- standardiser -------------------------------------------------------
  const standardiser = fitStandardiser(train.vectors)
  console.log('\nFeature statistics (healthy population):')
  FEATURE_NAMES.forEach((name, k) => {
    console.log(`  ${name.padEnd(14)} mean ${standardiser.mean[k].toFixed(3).padStart(10)}   sd ${standardiser.std[k].toFixed(3)}`)
  })

  // --- Isolation Forest ---------------------------------------------------
  const rng = makeRng(4242)
  const pool = train.vectors.map((v) => Array.from(standardise(v, standardiser)))
  const ifData = pool.length > IFOREST_SAMPLES
    ? (() => {
        const idx = Array.from({ length: pool.length }, (_, i) => i)
        for (let i = 0; i < IFOREST_SAMPLES; i++) {
          const j = i + Math.floor(rng.uniform() * (idx.length - i))
          ;[idx[i], idx[j]] = [idx[j], idx[i]]
        }
        return idx.slice(0, IFOREST_SAMPLES).map((i) => pool[i])
      })()
    : pool
  console.log(`\nTraining Isolation Forest — 128 trees, ψ=256, on ${ifData.length.toLocaleString()} vectors…`)
  const iforest = trainIsolationForest(ifData, { trees: 128, subsampleSize: 256, seed: 1337 })

  // --- LSTM autoencoder ---------------------------------------------------
  const seqs = train.sequences.slice(0, MAX_SEQUENCES).map((s) => s.map((v) => standardise(v, standardiser)))
  console.log(`Training LSTM autoencoder — ${SEQ_LEN}×${FEATURE_NAMES.length} → ${HIDDEN} → ${SEQ_LEN}×${FEATURE_NAMES.length}, on ${seqs.length.toLocaleString()} sequences…`)
  const net = new LstmAutoencoder(FEATURE_NAMES.length, HIDDEN, SEQ_LEN, 7)

  const order = seqs.map((_, i) => i)
  const lossHistory: number[] = []
  for (let epoch = 0; epoch < EPOCHS; epoch++) {
    // Shuffle each epoch so batches are not correlated by animal.
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(rng.uniform() * (i + 1))
      ;[order[i], order[j]] = [order[j], order[i]]
    }
    // Cosine decay — a large early step to escape the flat init, a small late
    // step so the reconstruction error settles instead of oscillating.
    const lr = LR * (0.5 * (1 + Math.cos((Math.PI * epoch) / EPOCHS)) * 0.9 + 0.1)
    let sum = 0
    let batches = 0
    for (let b = 0; b < order.length; b += BATCH) {
      const batch = order.slice(b, b + BATCH).map((i) => seqs[i])
      if (!batch.length) continue
      sum += net.trainBatch(batch, lr)
      batches++
    }
    const mean = sum / batches
    lossHistory.push(+mean.toFixed(6))
    const bar = '█'.repeat(Math.max(1, Math.round(30 * Math.min(1, mean))))
    console.log(`  epoch ${String(epoch + 1).padStart(2)}/${EPOCHS}  lr=${lr.toFixed(5)}  loss=${mean.toFixed(5)}  ${bar}`)
  }

  // --- calibration on held-out healthy data --------------------------------
  console.log('\nCalibrating score distributions on the held-out healthy cohort…')
  const lstmScores: number[] = []
  for (const s of calib.sequences) lstmScores.push(net.reconstructionError(s.map((v) => standardise(v, standardiser))))
  const ifScores: number[] = []
  for (const v of calib.vectors) ifScores.push(isolationScore(iforest, Array.from(standardise(v, standardiser))))
  lstmScores.sort((a, b) => a - b)
  ifScores.sort((a, b) => a - b)

  const calibration = {
    lstm: { q50: quantile(lstmScores, 0.5), q99: quantile(lstmScores, 0.99) },
    iforest: { q50: quantile(ifScores, 0.5), q99: quantile(ifScores, 0.99) },
  }
  console.log(`  LSTM  MSE   q50=${calibration.lstm.q50.toFixed(5)}  q99=${calibration.lstm.q99.toFixed(5)}`)
  console.log(`  iForest     q50=${calibration.iforest.q50.toFixed(5)}  q99=${calibration.iforest.q99.toFixed(5)}`)

  // Report where the healthy population lands after calibration. The
  // *instantaneous* fused score of a healthy animal has a real tail — that is
  // expected, and is why the Decision Support Layer bands the time-integrated
  // score instead. `evaluate.ts` measures the false-alarm rate that actually
  // results.
  const healthyFused = quantile(
    lstmScores.map((s, i) =>
      0.6 * calibrate(s, calibration.lstm) +
      0.4 * calibrate(ifScores[Math.min(i, ifScores.length - 1)], calibration.iforest),
    ),
    0.999,
  )

  // --- fusion weights ------------------------------------------------------
  /**
   * α = 0.6 / β = 0.4 — the sequence model carries more weight because the FMD
   * prodrome is a *trajectory* (fever climbing while rumination falls) that only
   * the autoencoder can see; the forest contributes point-wise novelty as a
   * safety net for presentations outside the trained temporal patterns. The
   * evaluation harness reports both single-detector ablations, so this split is
   * a measured choice rather than an assertion.
   */
  const fusion = { alpha: 0.6, beta: 0.4 }

  const model: SchmfModel = {
    version: `schmf-${new Date().toISOString().slice(0, 10)}`,
    trainedAt: new Date().toISOString(),
    featureNames: [...FEATURE_NAMES],
    seqLen: SEQ_LEN,
    featureWindow: FEATURE_WINDOW,
    hidden: HIDDEN,
    standardiser,
    lstm: net.serialise(),
    iforest,
    calibration,
    fusion,
    training: {
      trainAnimals: TRAIN_ANIMALS,
      calibrationAnimals: CALIB_ANIMALS,
      horizonEpochs: HORIZON,
      featureVectors: train.vectors.length,
      sequences: seqs.length,
      epochs: EPOCHS,
      batchSize: BATCH,
      finalLoss: lossHistory[lossHistory.length - 1],
      lossHistory,
      isolationTrees: iforest.trees.length,
      healthyFusedP999: +healthyFused.toFixed(4),
      wallClockSeconds: +((performance.now() - t0) / 1000).toFixed(1),
    },
    provenance:
      'Trained on HEALTHY animals only, generated by src/domain/fmd.ts from literature-parameterised ' +
      'physiology (rumination -60.91% PMC9503682; pyrexia 39.4-41.0 C PMC7183469/Merck/NADIS; dHR 7.2 bpm/C ' +
      'and dRR 1.4/C from human fever-coupling data, flagged as assumptions). No FMD data is used in training; ' +
      'the disease appears for the first time at test time in scripts/evaluate.ts. Scores are NOT a clinical validation.',
  }

  writeFileSync(SCHMF_MODEL_PATH, JSON.stringify(model))
  const secs = ((performance.now() - t0) / 1000).toFixed(1)
  console.log(`\n  healthy instantaneous fused score, 99.9th percentile: ${healthyFused.toFixed(3)}`)
  console.log('  (the banded score is time-integrated, so this tail does not become an alarm — see npm run evaluate)')
  console.log(`\n✔ Wrote ${SCHMF_MODEL_PATH} in ${secs}s`)
  console.log('  Next: npm run evaluate — measures detection delay and false-alarm rate on unseen infected animals.')
}

main()
