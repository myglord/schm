/**
 * SCHMF Layer 3 (second half) — Feature Engineering (§III-C).
 *
 * The paper lists eight engineered indicators that "collectively represent the
 * health status of individual animals":
 *
 *   • Average body temperature        • Feeding frequency
 *   • Heart rate variability          • Rumination duration
 *   • Respiration fluctuations        • Movement distance
 *   • Daily activity index            • Environmental stress indicators
 *
 * This module computes exactly those eight, over a causal rolling window of
 * preprocessed samples, and is the sole feature contract shared by the
 * Isolation Forest, the LSTM autoencoder and the training/evaluation scripts.
 * Changing the list here changes it everywhere — there is no second definition.
 */

import type { ProcessedSample } from './preprocess.js'
import { BASELINE, FEEDING_BOUT_MINUTES, FEEDING_IDLE_MINUTES, feedingDrive } from './telemetry.js'

export const FEATURE_NAMES = [
  'tempMean', // °C, window mean of environment-corrected core temperature
  'hrv', // ms, window mean SDNN
  'respFluct', // breaths/min, window standard deviation of respiration
  'activityIndex', // 0..100, window mean motion index
  'feedingFreq', // feeding bouts per day, extrapolated from the window
  'ruminationDur', // min/day, extrapolated from the window
  'movementDist', // m/day, extrapolated from the window
  'envStress', // THI units above the heat-stress threshold, window mean
] as const

export type FeatureName = (typeof FEATURE_NAMES)[number]
export type FeatureVector = number[] // ordered by FEATURE_NAMES
export const FEATURE_DIM = FEATURE_NAMES.length

/** Human-readable units, for the explanation panels in the console. */
export const FEATURE_UNITS: Record<FeatureName, string> = {
  tempMean: '°C',
  hrv: 'ms',
  respFluct: 'br/min σ',
  activityIndex: 'index',
  feedingFreq: 'bouts/day',
  ruminationDur: 'min/day',
  movementDist: 'm/day',
  envStress: 'THI above 72',
}

/**
 * An epoch counts as a feeding bout when jaw activity clears the midpoint
 * between idle chewing and a real bout. Cattle graze in discrete bouts around
 * dawn and dusk, so this threshold separates "was eating" from "was not"
 * cleanly, and the count over a window is a genuine frequency rather than a
 * saturated constant.
 */
const FEEDING_BOUT_THRESHOLD = (FEEDING_BOUT_MINUTES + FEEDING_IDLE_MINUTES) / 2

/**
 * The model's native cadence. One *monitoring epoch* is one sample from a
 * collar; 24 epochs make a day, so daily figures are extrapolated by 24/n.
 *
 * Epochs are a logical clock, not wall-clock seconds: training, evaluation and
 * live inference all count in epochs, so the features are directly comparable
 * whatever the physical sampling interval happens to be. The live demo
 * simulator compresses one epoch into one second; field hardware would map one
 * epoch to one hour.
 */
export const EPOCHS_PER_DAY = 24

/**
 * Compute the eight features from a window of preprocessed samples.
 * `window` must be in ascending time order and non-empty.
 */
export function extractFeatures(window: ProcessedSample[]): FeatureVector {
  const n = window.length
  if (n === 0) throw new Error('extractFeatures: empty window')

  let tempSum = 0
  let hrvSum = 0
  let actSum = 0
  let rumSum = 0
  let distSum = 0
  let envSum = 0
  let bouts = 0

  for (const s of window) {
    tempSum += s.values.temp
    hrvSum += s.values.hrv
    actSum += s.values.activity
    rumSum += s.values.rumination
    distSum += s.values.distance
    envSum += s.heatStress
    if (s.values.feeding >= FEEDING_BOUT_THRESHOLD) bouts++
  }

  // "Respiration fluctuations" is measured on the environment-corrected but
  // NOT yet EWMA-smoothed series: smoothing is designed to remove exactly the
  // variability this feature is trying to capture, so reading it off `values`
  // would report the filter's behaviour rather than the animal's.
  let respCorrSum = 0
  for (const s of window) respCorrSum += s.corrected.resp
  const respMean = respCorrSum / n
  let respVar = 0
  for (const s of window) respVar += (s.corrected.resp - respMean) ** 2
  // Sample standard deviation; a single-sample window has no fluctuation.
  const respFluct = n > 1 ? Math.sqrt(respVar / (n - 1)) : 0

  // Rates are scaled to a whole day so the features stay comparable regardless
  // of how long the window is.
  const perDay = EPOCHS_PER_DAY / n

  return [
    tempSum / n,
    hrvSum / n,
    respFluct,
    actSum / n,
    bouts * perDay,
    (rumSum / n) * EPOCHS_PER_DAY, // per-epoch → per-day
    (distSum / n) * EPOCHS_PER_DAY, // per-epoch → per-day
    envSum / n,
  ]
}

/**
 * Reference feature vector for a thermally-neutral healthy animal. Used to give
 * the console a "distance from healthy" reading per feature, and as a sanity
 * anchor in the tests.
 */
export function healthyReference(): FeatureVector {
  return [
    BASELINE.temp,
    BASELINE.hrv,
    // A healthy respiration series fluctuates by the sensor noise alone:
    // the ±4 br/min wobble has SD 4/√12.
    4 / Math.sqrt(12),

    BASELINE.activity,
    // Integrate the circadian feeding drive over the day.
    Array.from({ length: EPOCHS_PER_DAY }, (_, h) => feedingDrive(h)).reduce((a, b) => a + b, 0),
    BASELINE.rumination * EPOCHS_PER_DAY,
    BASELINE.distance * EPOCHS_PER_DAY,
    0, // no heat stress
  ]
}

/** Rolling window helper — keeps the last `size` samples, in time order. */
export class FeatureWindow {
  private buf: ProcessedSample[] = []
  constructor(readonly size: number) {}

  push(s: ProcessedSample) {
    this.buf.push(s)
    if (this.buf.length > this.size) this.buf.shift()
  }
  get full() {
    return this.buf.length >= this.size
  }
  get length() {
    return this.buf.length
  }
  /** Feature vector over the current window, or null before it fills. */
  features(): FeatureVector | null {
    return this.buf.length ? extractFeatures(this.buf) : null
  }
  /** The raw window, for sequence models that need per-step features. */
  samples(): ProcessedSample[] {
    return this.buf
  }
}
