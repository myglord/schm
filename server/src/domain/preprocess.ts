/**
 * SCHMF Layer 3 — Data Preprocessing (§III-C).
 *
 * Raw collar telemetry arrives noisy, gappy and confounded by the weather. This
 * module implements the four mechanisms the paper specifies, in the order it
 * specifies them, as one stateful per-animal pipeline:
 *
 *   1. Kalman-filter imputation     — reconstruct dropped channels
 *   2. THI-based compensation       — remove the environmental heat load
 *   3. IQR outlier rejection        — discard physiologically impossible spikes
 *   4. EWMA smoothing               — suppress residual sensor jitter
 *
 * The pipeline is deliberately *causal*: every step uses only samples already
 * seen, never the future. That matters because the same code runs online in the
 * ingestion path and offline in the evaluation harness — if it peeked ahead,
 * the reported detection-delay figures would be fiction.
 *
 * An IQR rejection is not simply dropped: the sample is treated as missing and
 * handed back to the Kalman predictor, so a rejected spike still advances the
 * state estimate instead of leaving a hole. That is why imputation is listed
 * first yet also runs last for rejected channels.
 */

import {
  CHANNEL_RANGE,
  VITALS_CHANNELS,
  clamp,
  heatLoad,
  thi,
  type Vitals,
  type VitalsChannel,
} from './telemetry.js'

// ---------------------------------------------------------------------------
// 1 · Kalman filter (constant-velocity, scalar observation)
// ---------------------------------------------------------------------------

/**
 * Measurement-noise variance per channel, R.
 *
 * These are not guesses: each is the variance of the sensor jitter the
 * acquisition model in `telemetry.ts` actually injects. That model perturbs a
 * channel with a uniform ±amp/2 wobble, whose variance is amp²/12 — so R is
 * derived directly from the published dispersions those amplitudes reproduce.
 */
const R: Record<VitalsChannel, number> = {
  temp: 0.3 ** 2 / 12,
  heart: 6 ** 2 / 12,
  hrv: 14 ** 2 / 12,
  resp: 4 ** 2 / 12,
  rumination: 7 ** 2 / 12,
  activity: 12 ** 2 / 12,
  feeding: 5 ** 2 / 12,
  steps: 40 ** 2 / 12,
  distance: 30 ** 2 / 12,
  ambientTemp: 6 ** 2 / 12,
  humidity: 16 ** 2 / 12,
  ammonia: 3 ** 2 / 12,
  airQuality: 24 ** 2 / 12,
}

/**
 * Process noise as a fraction of measurement noise. Below 1 the filter trusts
 * its own physiological model more than any single noisy sample — which is
 * exactly the behaviour wanted from a 1 Hz collar — while staying high enough
 * to track a genuine fever ramp without lag.
 */
const Q_FACTOR = 0.06

/**
 * A 1-D constant-velocity Kalman filter: state = [level, rate].
 *
 * Two details matter here, and getting either wrong makes the filter worse than
 * no filter at all:
 *
 *  1. Q uses the proper discrete-time constant-velocity form,
 *     Q = q·[[dt⁴/4, dt³/2], [dt³/2, dt²]], which puts MORE noise on the rate
 *     than on the level. An ad-hoc diagonal that does the opposite makes the
 *     velocity estimate stiff: the filter learns a positive slope during a
 *     fever ramp and then cannot unlearn it when the animal plateaus, so it
 *     extrapolates upward forever. That failure is silent and produces
 *     confident, impossible readings.
 *
 *  2. The level is saturated to the channel's physical range. A state estimate
 *     outside the sensor's envelope is not uncertainty, it is divergence, and
 *     the velocity is zeroed when it happens so the filter stops pushing.
 */
export class KalmanChannel {
  private x: [number, number] = [0, 0]
  // Covariance P, stored as [p00, p01, p10, p11].
  private P: [number, number, number, number] = [1, 0, 0, 1]
  private initialised = false
  private readonly r: number
  private readonly q: number

  constructor(
    measurementNoise: number,
    private readonly min = -Infinity,
    private readonly max = Infinity,
  ) {
    this.r = measurementNoise
    this.q = measurementNoise * Q_FACTOR
  }

  /** Saturate the level; a pinned estimate must not keep accelerating. */
  private saturate() {
    if (this.x[0] < this.min) {
      this.x[0] = this.min
      if (this.x[1] < 0) this.x[1] = 0
    } else if (this.x[0] > this.max) {
      this.x[0] = this.max
      if (this.x[1] > 0) this.x[1] = 0
    }
  }

  get level() {
    return this.x[0]
  }
  get rate() {
    return this.x[1]
  }
  get ready() {
    return this.initialised
  }

  /** Predict-only step — this IS the imputation when a channel is missing. */
  predict(dt = 1): number {
    if (!this.initialised) return this.x[0]
    const [l, v] = this.x
    this.x = [l + v * dt, v]
    const [p00, p01, p10, p11] = this.P
    // P = F P Fᵀ + Q, with F = [[1, dt], [0, 1]] and the standard
    // constant-velocity Q = q·[[dt⁴/4, dt³/2], [dt³/2, dt²]].
    const dt2 = dt * dt
    const dt3 = dt2 * dt
    const dt4 = dt3 * dt
    this.P = [
      p00 + dt * (p10 + p01) + dt2 * p11 + (this.q * dt4) / 4,
      p01 + dt * p11 + (this.q * dt3) / 2,
      p10 + dt * p11 + (this.q * dt3) / 2,
      p11 + this.q * dt2,
    ]
    this.saturate()
    return this.x[0]
  }

  /** Full predict + correct step against an observed value. */
  update(z: number, dt = 1): number {
    if (!this.initialised) {
      this.x = [clamp(z, this.min, this.max), 0]
      this.P = [this.r, 0, 0, this.r]
      this.initialised = true
      return this.x[0]
    }
    this.predict(dt)
    const [p00, p01, p10, p11] = this.P
    const s = p00 + this.r
    const k0 = p00 / s
    const k1 = p10 / s
    const y = z - this.x[0]
    this.x = [this.x[0] + k0 * y, this.x[1] + k1 * y]
    // P = (I - K H) P, with H = [1, 0].
    this.P = [
      (1 - k0) * p00,
      (1 - k0) * p01,
      p10 - k1 * p00,
      p11 - k1 * p01,
    ]
    this.saturate()
    return this.x[0]
  }
}

// ---------------------------------------------------------------------------
// 2 · THI-based environmental compensation
// ---------------------------------------------------------------------------

/**
 * Subtract the heat load a THI of `thiValue` imposes on each affected channel.
 *
 * The slopes come from `telemetry.ts` — the very same constants the acquisition
 * model uses to *add* the load — so compensation is the exact algebraic inverse
 * of the environmental forcing rather than an independently tuned correction.
 * A 41 °C afternoon therefore stops looking like a fever, which is the single
 * biggest source of false alarms the paper calls out.
 */
export function compensate(v: Pick<Vitals, 'temp' | 'heart' | 'resp' | 'rumination' | 'activity'>, thiValue: number) {
  const load = heatLoad(thiValue)
  return {
    temp: v.temp - load.temp,
    heart: v.heart - load.heart,
    resp: v.resp - load.resp,
    rumination: v.rumination - load.rumination,
    activity: v.activity - load.activity,
  }
}

// ---------------------------------------------------------------------------
// 3 · IQR outlier gate
// ---------------------------------------------------------------------------

/** Tukey fence multiplier. 1.5 = the standard outlier fence; 3 = "far out". */
const IQR_K = 3

/**
 * Rolling interquartile-range gate. Uses the *far out* fence (k = 3) rather
 * than the usual 1.5: at k = 1.5 a genuine fever ramp trips the gate and gets
 * erased, which would defeat the entire detector. k = 3 rejects sensor faults
 * and transmission corruption while letting real physiology through.
 */
export class IqrGate {
  private buf: number[] = []
  constructor(private readonly window = 64, private readonly minSamples = 16) {}

  /** Returns true when `value` lies outside the fence built from history. */
  isOutlier(value: number): boolean {
    if (this.buf.length < this.minSamples) return false
    const s = [...this.buf].sort((a, b) => a - b)
    const q = (p: number) => {
      const i = (s.length - 1) * p
      const lo = Math.floor(i)
      const hi = Math.ceil(i)
      return s[lo] + (s[hi] - s[lo]) * (i - lo)
    }
    const q1 = q(0.25)
    const q3 = q(0.75)
    const iqr = q3 - q1
    if (iqr === 0) return false
    return value < q1 - IQR_K * iqr || value > q3 + IQR_K * iqr
  }

  push(value: number) {
    this.buf.push(value)
    if (this.buf.length > this.window) this.buf.shift()
  }
}

// ---------------------------------------------------------------------------
// 4 · EWMA smoothing
// ---------------------------------------------------------------------------

/** Exponentially weighted moving average. */
export class Ewma {
  private s: number | null = null
  constructor(private readonly alpha = 0.35) {}
  get value() {
    return this.s ?? 0
  }
  push(v: number): number {
    this.s = this.s === null ? v : this.alpha * v + (1 - this.alpha) * this.s
    return this.s
  }
}

const EWMA_ALPHA = 0.35

// ---------------------------------------------------------------------------
// The pipeline
// ---------------------------------------------------------------------------

/** A raw sample where any channel may be absent (dropped packet / dead sensor). */
export type RawSample = { t: number } & Partial<Record<VitalsChannel, number>> & {
  lat?: number
  lon?: number
  battery?: number
  signal?: number
}

export type ProcessedSample = {
  t: number
  /** Cleaned, environment-corrected, smoothed channel values. */
  values: Record<VitalsChannel, number>
  /** Values after imputation + compensation but BEFORE smoothing — for audit. */
  corrected: Record<VitalsChannel, number>
  /** Channels reconstructed by the Kalman filter because they were missing. */
  imputed: VitalsChannel[]
  /** Channels rejected by the IQR gate and replaced by the Kalman prediction. */
  outliers: VitalsChannel[]
  /** Temperature-humidity index of this sample. */
  thi: number
  /** Heat load above the THI threshold, 0 when the animal is thermally neutral. */
  heatStress: number
}

/**
 * Per-animal preprocessing state. One instance per animal; feed it samples in
 * time order and it emits clean, comparable feature-ready readings.
 */
export type PreprocessorOptions = {
  /**
   * Disable THI compensation. Only used by the evaluation harness, to measure
   * what the environmental-correction stage is actually worth — the paper
   * attributes a large share of the false-alarm problem in prior systems to
   * its absence, and that claim should be measured rather than asserted.
   */
  compensate?: boolean
}

export class Preprocessor {
  private kalman = new Map<VitalsChannel, KalmanChannel>()
  private gates = new Map<VitalsChannel, IqrGate>()
  private ewma = new Map<VitalsChannel, Ewma>()
  private lastT: number | null = null
  private readonly useCompensation: boolean

  constructor(opts: PreprocessorOptions = {}) {
    this.useCompensation = opts.compensate ?? true
    for (const c of VITALS_CHANNELS) {
      const [min, max] = CHANNEL_RANGE[c]
      this.kalman.set(c, new KalmanChannel(R[c], min, max))
      this.gates.set(c, new IqrGate())
      this.ewma.set(c, new Ewma(EWMA_ALPHA))
    }
  }

  process(sample: RawSample): ProcessedSample {
    // Sample spacing in units of the nominal interval, so the Kalman filter
    // widens its uncertainty correctly after a gateway outage.
    const dt = this.lastT === null ? 1 : Math.max(1, Math.min(64, (sample.t - this.lastT) / 60_000))
    this.lastT = sample.t

    const imputed: VitalsChannel[] = []
    const outliers: VitalsChannel[] = []
    const stage1 = {} as Record<VitalsChannel, number>

    // --- 1 & 3 · Kalman imputation with an IQR gate in front of the update ---
    for (const c of VITALS_CHANNELS) {
      const kf = this.kalman.get(c)!
      const gate = this.gates.get(c)!
      const z = sample[c]

      if (z === undefined || z === null || !Number.isFinite(z)) {
        // Missing channel → predict-only step. This is the imputation.
        stage1[c] = kf.predict(dt)
        imputed.push(c)
        continue
      }
      if (gate.isOutlier(z)) {
        // Rejected spike → treated exactly like a missing value.
        stage1[c] = kf.predict(dt)
        outliers.push(c)
        continue
      }
      stage1[c] = kf.update(z, dt)
      gate.push(z)
    }

    // --- 2 · THI compensation -------------------------------------------------
    const thiValue = thi(stage1.ambientTemp, stage1.humidity)
    const corrected: Record<VitalsChannel, number> = this.useCompensation
      ? { ...stage1, ...compensate(stage1, thiValue) }
      : { ...stage1 }

    // --- 4 · EWMA smoothing ---------------------------------------------------
    const values = {} as Record<VitalsChannel, number>
    for (const c of VITALS_CHANNELS) values[c] = this.ewma.get(c)!.push(corrected[c])

    return {
      t: sample.t,
      values,
      corrected,
      imputed,
      outliers,
      thi: +thiValue.toFixed(2),
      heatStress: +Math.max(0, thiValue - 72).toFixed(2),
    }
  }
}
