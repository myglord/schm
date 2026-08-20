/**
 * SCHMF Layer 4 — the Intelligence Layer, assembled (§III).
 *
 * Two detectors, deliberately complementary, fused into one score:
 *
 *   S_lstm     LSTM autoencoder reconstruction error over the last SEQ_LEN
 *              feature vectors. Learns the *temporal shape* of healthy
 *              physiology, so it fires on a slow prodromal drift that never
 *              leaves the normal range at any single instant.
 *   S_iforest  Isolation Forest score of the newest feature vector. Purely
 *              unsupervised over the joint feature distribution, so it fires on
 *              a point that is simply somewhere no healthy animal has been —
 *              including presentations the autoencoder was never trained on.
 *
 *   S_fused = α·S_lstm + β·S_iforest        (§III-C, α + β = 1)
 *
 * ── Calibration ───────────────────────────────────────────────────────────
 * The two raw scores live on incomparable scales (a mean squared error vs. a
 * path-length ratio), so adding them directly would be meaningless. Both are
 * therefore mapped through the empirical distribution of the HEALTHY training
 * data:
 *
 *     z = (raw − q50) / (q99 − q50)
 *     S = 1 − 2^(−max(0, z))
 *
 * which reads: 0 at the healthy median, exactly 0.5 at the 99th percentile of
 * healthy animals, saturating toward 1. After this both scores mean the same
 * thing — "how far past the healthy population is this?" — and the weighted sum
 * in the paper is well defined.
 */

import { readFileSync, existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

import {
  FEATURE_NAMES,
  FEATURE_DIM,
  extractFeatures,
  type FeatureVector,
} from '../../domain/features.js'
import { Preprocessor, type ProcessedSample, type RawSample } from '../../domain/preprocess.js'
import { riskBand, setBandThresholds, type BandThresholds, type RiskBand } from '../../domain/telemetry.js'
import {
  isolationScore,
  type IsolationForestModel,
} from './iforest.js'
import { LstmAutoencoder, type LstmAutoencoderWeights } from './lstm.js'

const __dirname = dirname(fileURLToPath(import.meta.url))
export const SCHMF_MODEL_PATH = join(__dirname, 'schmf.model.json')

// ---------------------------------------------------------------------------
// Architecture constants — shared by training, evaluation and live inference
// ---------------------------------------------------------------------------

/**
 * Trailing epochs each feature vector is computed over.
 *
 * Measured trade-off (200-animal evaluation, `npm run evaluate`): widening this
 * to 12 averages away more sensor noise and cuts the false-alarm rate roughly
 * threefold, but it also smears the earliest, faintest part of the prodrome and
 * halves the share of animals warned 48 h or more ahead. Early warning is what
 * this system exists for, so 6 is the deployed value and the false alarms are
 * absorbed by the four-band escalation ladder — a healthy animal that touches
 * "high" costs a vet glance, not an intervention.
 */
export const FEATURE_WINDOW = 6
/** Feature vectors the LSTM autoencoder sees at once (≈ one simulated day). */
export const SEQ_LEN = 24
/** Encoder / decoder hidden width. */
export const HIDDEN = 16
/** Epochs of history needed before the Intelligence Layer can score at all. */
export const WARMUP_EPOCHS = FEATURE_WINDOW + SEQ_LEN - 1

// ---------------------------------------------------------------------------
// Model file
// ---------------------------------------------------------------------------

export type Calibration = { q50: number; q99: number }

export type SchmfModel = {
  version: string
  trainedAt: string
  featureNames: string[]
  seqLen: number
  featureWindow: number
  hidden: number
  standardiser: { mean: number[]; std: number[] }
  lstm: LstmAutoencoderWeights
  iforest: IsolationForestModel
  calibration: { lstm: Calibration; iforest: Calibration }
  fusion: { alpha: number; beta: number }
  /** Decision-layer band thresholds, calibrated post-hoc. Absent = use defaults. */
  thresholds?: BandThresholds & { calibration?: Record<string, unknown> }
  training: Record<string, unknown>
  provenance: string
}

let cached: { model: SchmfModel; net: LstmAutoencoder } | null | undefined

function load(): { model: SchmfModel; net: LstmAutoencoder } | null {
  if (cached !== undefined) return cached
  try {
    if (!existsSync(SCHMF_MODEL_PATH)) {
      cached = null
      return cached
    }
    const model = JSON.parse(readFileSync(SCHMF_MODEL_PATH, 'utf8')) as SchmfModel
    // Adopt the calibrated decision thresholds shipped with the model, so the
    // bands the console shows are the ones the operating point was chosen at.
    if (model.thresholds) setBandThresholds(model.thresholds)
    cached = { model, net: LstmAutoencoder.from(model.lstm) }
  } catch {
    cached = null
  }
  return cached
}

/** Drop the cache — called by the trainer after writing new weights. */
export function reloadSchmf() {
  cached = undefined
}

export function schmfInfo() {
  const l = load()
  if (!l) {
    return {
      trained: false as const,
      note: 'No schmf.model.json yet — run `npm run train`. The Intelligence Layer falls back to the clinical risk index until then.',
    }
  }
  const { model } = l
  return {
    trained: true as const,
    version: model.version,
    trainedAt: model.trainedAt,
    architecture: {
      featureWindow: model.featureWindow,
      seqLen: model.seqLen,
      hidden: model.hidden,
      featureDim: model.featureNames.length,
      isolationTrees: model.iforest.trees.length,
      isolationSubsample: model.iforest.subsampleSize,
    },
    features: model.featureNames,
    fusion: model.fusion,
    calibration: model.calibration,
    thresholds: model.thresholds ?? null,
    training: model.training,
    provenance: model.provenance,
  }
}

// ---------------------------------------------------------------------------
// Scoring
// ---------------------------------------------------------------------------

/** Empirical-CDF calibration: 0 at the healthy median, 0.5 at the 99th pct. */
export function calibrate(raw: number, c: Calibration): number {
  const span = c.q99 - c.q50
  if (!(span > 0)) return raw > c.q50 ? 1 : 0
  const z = (raw - c.q50) / span
  if (z <= 0) return 0
  return 1 - Math.pow(2, -z)
}

export function standardise(f: FeatureVector, s: { mean: number[]; std: number[] }): Float64Array {
  const out = new Float64Array(f.length)
  for (let i = 0; i < f.length; i++) out[i] = (f[i] - s.mean[i]) / (s.std[i] || 1)
  return out
}

export type IntelligenceScore = {
  /** Calibrated LSTM-autoencoder anomaly, 0..1. */
  sLstm: number
  /** Calibrated Isolation-Forest anomaly, 0..1. */
  sIforest: number
  /** α·S_lstm + β·S_iforest for THIS epoch, 0..1. */
  sFused: number
  /**
   * The fused score after temporal integration — an EWMA over epochs.
   *
   * This is the number the Decision Support Layer bands, and the reason the
   * false-alarm rate is liveable. A single healthy animal will occasionally
   * throw a high instantaneous score; a *disease* holds the score high for
   * epoch after epoch. Integrating over time lets a transient decay away while
   * a genuine prodromal drift accumulates, which is precisely the trade the
   * paper's EWMA stage is there to make.
   */
  sSustained: number
  /** The sustained score on the 0..100 console scale. */
  risk: number
  /** Instantaneous fused score on the 0..100 scale, before integration. */
  instantRisk: number
  band: RiskBand
  /** Raw, uncalibrated detector outputs — useful when debugging drift. */
  raw: { lstm: number; iforest: number }
  /** Which features the autoencoder failed hardest to reconstruct. */
  featureError: Array<{ feature: string; error: number }>
  modelVersion: string
}

/**
 * Temporal-integration constant for the sustained score. α = 0.12 gives an
 * effective memory of ~8 epochs: fast enough that a real prodrome escalates
 * within a third of a simulated day, slow enough that an isolated spike never
 * reaches the "high" band on its own.
 */
export const SUSTAIN_ALPHA = 0.12

/**
 * Score a sequence of feature vectors. `seq` must hold exactly `seqLen`
 * vectors in ascending time order; the Isolation Forest scores the last one.
 *
 * `prevSustained` carries the temporal integration forward; pass the previous
 * epoch's `sSustained`, or omit it to start the integrator at this epoch's
 * value.
 */
export function scoreSequence(seq: FeatureVector[], prevSustained?: number): IntelligenceScore | null {
  const l = load()
  if (!l) return null
  const { model, net } = l
  if (seq.length !== model.seqLen) return null

  const std = seq.map((f) => standardise(f, model.standardiser))
  const rawLstm = net.reconstructionError(std)
  const rawIf = isolationScore(model.iforest, Array.from(standardise(seq[seq.length - 1], model.standardiser)))

  const sLstm = calibrate(rawLstm, model.calibration.lstm)
  const sIforest = calibrate(rawIf, model.calibration.iforest)
  const { alpha, beta } = model.fusion
  const sFused = alpha * sLstm + beta * sIforest
  const sSustained =
    prevSustained === undefined
      ? sFused
      : SUSTAIN_ALPHA * sFused + (1 - SUSTAIN_ALPHA) * prevSustained
  const risk = Math.round(sSustained * 100)

  const perFeature = net.perFeatureError(std)
  const featureError = perFeature
    .map((error, i) => ({ feature: model.featureNames[i] ?? FEATURE_NAMES[i], error: +error.toFixed(4) }))
    .sort((a, b) => b.error - a.error)

  return {
    sLstm: +sLstm.toFixed(4),
    sIforest: +sIforest.toFixed(4),
    sFused: +sFused.toFixed(4),
    sSustained: +sSustained.toFixed(4),
    risk,
    instantRisk: Math.round(sFused * 100),
    band: riskBand(risk),
    raw: { lstm: +rawLstm.toFixed(6), iforest: +rawIf.toFixed(6) },
    featureError,
    modelVersion: model.version,
  }
}

// ---------------------------------------------------------------------------
// Online per-animal state
// ---------------------------------------------------------------------------

/**
 * Everything the pipeline needs to remember about one animal between samples:
 * the preprocessing filters, the trailing sample window the features are cut
 * from, and the sequence of feature vectors the autoencoder consumes.
 *
 * Instances live in `AnimalPipelines` below and are hydrated from the database
 * on first use, so a server restart does not blind the detector.
 */
export class AnimalPipeline {
  readonly pre = new Preprocessor()
  private samples: ProcessedSample[] = []
  private seq: FeatureVector[] = []
  private sustained: number | undefined

  /** Feed one raw sample; returns the preprocessing trace and any score. */
  push(raw: RawSample): { processed: ProcessedSample; features: FeatureVector | null; score: IntelligenceScore | null } {
    const processed = this.pre.process(raw)

    this.samples.push(processed)
    if (this.samples.length > FEATURE_WINDOW) this.samples.shift()

    let features: FeatureVector | null = null
    if (this.samples.length === FEATURE_WINDOW) {
      features = extractFeatures(this.samples)
      this.seq.push(features)
      if (this.seq.length > SEQ_LEN) this.seq.shift()
    }

    const score = this.seq.length === SEQ_LEN ? scoreSequence(this.seq, this.sustained) : null
    if (score) this.sustained = score.sSustained
    return { processed, features, score }
  }

  /** Epochs still needed before the Intelligence Layer can score. */
  get warmupRemaining(): number {
    if (this.seq.length >= SEQ_LEN) return 0
    const seen = Math.max(0, this.samples.length - FEATURE_WINDOW) + this.seq.length
    return Math.max(0, WARMUP_EPOCHS - (seen + this.samples.length))
  }
  get ready(): boolean {
    return this.seq.length >= SEQ_LEN
  }
  get sequenceLength(): number {
    return this.seq.length
  }
  get sequence(): FeatureVector[] {
    return this.seq
  }
}

/**
 * Registry of per-animal pipelines. Bounded so a very large tenant cannot grow
 * the heap without limit; the least recently used animal is evicted and simply
 * re-warms from the database the next time it reports.
 */
class PipelineRegistry {
  private map = new Map<string, AnimalPipeline>()
  constructor(private readonly limit = 5000) {}

  get(animalId: string): AnimalPipeline {
    const existing = this.map.get(animalId)
    if (existing) {
      // Refresh LRU position.
      this.map.delete(animalId)
      this.map.set(animalId, existing)
      return existing
    }
    const fresh = new AnimalPipeline()
    this.map.set(animalId, fresh)
    if (this.map.size > this.limit) {
      const oldest = this.map.keys().next().value
      if (oldest !== undefined) this.map.delete(oldest)
    }
    return fresh
  }

  reset(animalId: string) {
    this.map.delete(animalId)
  }
  get size() {
    return this.map.size
  }
}

export const pipelines = new PipelineRegistry()

export { FEATURE_NAMES, FEATURE_DIM }
