import { readFileSync, existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
/**
 * The supervised per-reading classifier only ever reads four channels, so it
 * takes exactly those rather than a whole `Vitals`. That keeps it callable from
 * the ingestion path (which holds preprocessed values, not a raw reading) and
 * from `/ai/predict` (which may be handed a partial reading) without either
 * caller having to fabricate channels the model does not use.
 */
export type ClassifierInput = {
  temp: number
  heart: number
  resp: number
  rumination: number
}

/**
 * FMD / disease-risk classifier.
 *
 * A logistic-regression model trained offline on the public cattle dataset
 * (see `scripts/train.ts`, Phase 5) and serialised to `model.weights.json`.
 * Feature order and standardisation must match the training script exactly.
 *
 * If no trained weights are present yet, we fall back to a calibrated heuristic
 * so the pipeline still returns sensible probabilities.
 */

const __dirname = dirname(fileURLToPath(import.meta.url))
const WEIGHTS_PATH = join(__dirname, 'model.weights.json')

// Features shared by BOTH the training data (Kaggle 250k healthy baselines +
// the small dataset's real FMD fever readings) AND live collar telemetry. These
// four are the physiological FMD prodrome signals.
export const FEATURES = ['temp', 'heart', 'resp', 'rumination'] as const
export type FeatureName = (typeof FEATURES)[number]

export type ModelWeights = {
  version: string
  trainedAt: string
  featureOrder: FeatureName[]
  mean: number[] // per-feature standardisation
  std: number[]
  weights: number[] // logistic-regression coefficients
  bias: number
  threshold: number // decision threshold on probability
  metrics?: Record<string, number>
}

let cached: ModelWeights | null | undefined

function loadWeights(): ModelWeights | null {
  if (cached !== undefined) return cached
  try {
    if (existsSync(WEIGHTS_PATH)) {
      cached = JSON.parse(readFileSync(WEIGHTS_PATH, 'utf8')) as ModelWeights
    } else {
      cached = null
    }
  } catch {
    cached = null
  }
  return cached
}

/** Reset the weights cache (used by the trainer after writing new weights). */
export function reloadModel() {
  cached = undefined
}

export function extractFeatures(v: ClassifierInput): number[] {
  return [v.temp, v.heart, v.resp, v.rumination]
}

const sigmoid = (z: number) => 1 / (1 + Math.exp(-z))

export type Classification = {
  label: 'healthy' | 'at_risk'
  probability: number // P(disease/at-risk) 0..1
  source: 'model' | 'heuristic'
  modelVersion: string
}

/**
 * Heuristic fallback — a smooth logistic over the dominant FMD signals, used
 * only when no trained `model.weights.json` is present.
 *
 * The coefficients are not hand-tuned: they are the trained logistic-regression
 * weights algebraically de-standardised into raw units (wᵢ / stdᵢ) and
 * re-centred on the healthy baseline medians of the training data
 * (`prisma/data/cattle_health_baseline.csv`: 38.5 °C, 65 bpm, 25 breaths/min,
 * rumination 20). That keeps the fallback in agreement with the model instead
 * of contradicting it — an important property, because this path fails silently.
 *
 * Re-derive after retraining with, using model.weights.json:
 *   perUnit[i] = weights[i] / std[i]
 *   intercept  = bias - Σ weights[i]·mean[i]/std[i] + Σ perUnit[i]·BASELINE[i]
 */
const HEURISTIC_BASELINE = { temp: 38.5, heart: 65, resp: 25, rumination: 20 }

function heuristic(v: ClassifierInput): number {
  const z =
    -3.5866 +
    3.2366 * (v.temp - HEURISTIC_BASELINE.temp) +
    0.0507 * (v.heart - HEURISTIC_BASELINE.heart) +
    0.0409 * (v.resp - HEURISTIC_BASELINE.resp) +
    -0.102 * (v.rumination - HEURISTIC_BASELINE.rumination)
  return sigmoid(z)
}

export function classifyReading(v: ClassifierInput): Classification {
  const w = loadWeights()
  if (!w) {
    const p = heuristic(v)
    return {
      label: p >= 0.5 ? 'at_risk' : 'healthy',
      probability: +p.toFixed(4),
      source: 'heuristic',
      modelVersion: 'heuristic-1',
    }
  }
  const feats = extractFeatures(v)
  let z = w.bias
  for (let i = 0; i < w.weights.length; i++) {
    const standardised = (feats[i] - w.mean[i]) / (w.std[i] || 1)
    z += w.weights[i] * standardised
  }
  const p = sigmoid(z)
  return {
    label: p >= w.threshold ? 'at_risk' : 'healthy',
    probability: +p.toFixed(4),
    source: 'model',
    modelVersion: w.version,
  }
}

/**
 * Per-feature contribution to the log-odds (a lightweight SHAP-style
 * explanation): weight × standardised feature value. Positive pushes toward
 * "at_risk". Returns contributions sorted by magnitude.
 */
export function explain(v: ClassifierInput) {
  const w = loadWeights()
  const feats = extractFeatures(v)
  if (!w) {
    return {
      source: 'heuristic' as const,
      baseline: -3.5866,
      contributions: FEATURES.map((name, i) => ({ feature: name, value: feats[i], contribution: 0 })),
    }
  }
  const contributions = FEATURES.map((name, i) => {
    const standardised = (feats[i] - w.mean[i]) / (w.std[i] || 1)
    return { feature: name, value: feats[i], contribution: +(w.weights[i] * standardised).toFixed(4) }
  })
  contributions.sort((a, b) => Math.abs(b.contribution) - Math.abs(a.contribution))
  return { source: 'model' as const, baseline: +w.bias.toFixed(4), contributions }
}

/**
 * Anomaly score — mean squared z-distance of the reading from the healthy
 * training distribution (an Isolation-Forest-style novelty proxy). >~2 is
 * unusual, >~4 is a strong outlier.
 */
export function anomalyScore(v: ClassifierInput): number {
  const w = loadWeights()
  const feats = extractFeatures(v)
  if (!w) return 0
  let sum = 0
  for (let i = 0; i < feats.length; i++) {
    const z = (feats[i] - w.mean[i]) / (w.std[i] || 1)
    sum += z * z
  }
  return +Math.sqrt(sum / feats.length).toFixed(3)
}

export function modelInfo() {
  const w = loadWeights()
  if (!w) return { trained: false, version: 'heuristic-1', source: 'heuristic' as const }
  return {
    trained: true,
    version: w.version,
    trainedAt: w.trainedAt,
    features: w.featureOrder,
    threshold: w.threshold,
    metrics: w.metrics ?? {},
    source: 'model' as const,
  }
}
