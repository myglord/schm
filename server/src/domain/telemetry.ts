/**
 * SCHMF Layer 1 — Data Acquisition.
 *
 * The sensor model and the clinical risk index, shared by the built-in
 * simulator, the out-of-process collar fleet, the ingestion pipeline and the
 * evaluation harness. Channel set follows §III-A of the paper:
 *
 *   physiological  body temperature, heart rate, heart-rate variability,
 *                  respiration rate, rumen activity (rumination)
 *   behavioural    activity index, feeding duration, rumination duration,
 *                  step count and GPS movement trajectory
 *   environmental  ambient temperature, relative humidity, ammonia, air quality
 *
 * Every constant that shapes a signal is either cited or explicitly flagged as
 * a documented assumption — see CITATIONS. The same constants are used by
 * `preprocess.ts` to invert the environmental load, so the compensation model
 * and the sensor model cannot silently drift apart.
 *
 * CITATIONS
 *  [1] Ranjan et al. 2016, PMC7183469 — experimental FMD in cattle: pyrexia
 *      >39.4 °C from day 2, peak day 2-3.
 *  [2] Merck Veterinary Manual, "Foot-and-Mouth Disease in Animals" — fever
 *      ~40 °C; incubation 2-14 d in cattle.
 *  [3] NADIS / Business Queensland FMD clinical signs — pyrexia to 41 °C,
 *      lameness, salivation, anorexia.
 *  [4] Džermeikaitė et al. 2022, Animals, PMC9503682 — healthy rumination
 *      25.70 ± 2.02 min/hr; −60.91 % over the 4 days before diagnosis.
 *  [5] Liebermeister's rule / acute-admission cohorts — ΔHR ≈ 7.2 bpm per °C,
 *      ΔRR ≈ 1.4 breaths/min per °C. HUMAN clinical data: no cattle-specific
 *      quantified FMD coupling was found, so these are documented assumptions.
 *  [6] NRC 1971 temperature-humidity index, as used throughout the dairy
 *      heat-stress literature; THI ≥ 72 is the classical stress threshold.
 *  [7] Berman et al. / West 2003 dairy heat-stress responses — respiration rate
 *      is the first and steepest response to rising THI, rectal temperature
 *      rises far more slowly. Slopes below are order-of-magnitude fits to that
 *      literature and are flagged as assumptions, not measured coefficients.
 */

// ---------------------------------------------------------------------------
// Channel model
// ---------------------------------------------------------------------------

/** Environmental context a reading was taken in (Layer 1, environmental). */
export type Environment = {
  ambientTemp: number // °C
  humidity: number // % RH
  ammonia: number // ppm
  airQuality: number // AQI 0..500
}

/** One fully-populated multi-sensor sample. */
export type Vitals = {
  t: number // epoch ms

  // physiological
  temp: number // °C, rumen bolus / ear-tag core temperature
  heart: number // bpm, PPG
  hrv: number // ms, SDNN from the PPG inter-beat series
  resp: number // breaths/min
  rumination: number // min/hr, rumen activity

  // behavioural
  activity: number // motion index 0..100, triaxial accelerometer
  feeding: number // min/hr, jaw/microphone feeding detection
  steps: number // steps/hr
  distance: number // m/hr, GPS trajectory length
  lat: number // GPS
  lon: number

  // environmental
  ambientTemp: number // °C
  humidity: number // % RH
  ammonia: number // ppm
  airQuality: number // AQI 0..500

  // housekeeping
  battery: number // %
  signal: number // %
}

/** The subset a device transmits (everything but the server-assigned clock). */
export type Reading = Omit<Vitals, 't'>

/**
 * Physiologically / physically plausible range for each channel.
 *
 * These are the SENSOR'S operating envelope, not soft preferences. Any estimate
 * outside them is wrong rather than merely uncertain, so the preprocessing
 * layer saturates there — an unbounded state estimator will happily report a
 * 45 °C cow, and every feature computed downstream would inherit the error.
 * The ingest schema validates incoming readings against the same bounds.
 */
export const CHANNEL_RANGE = {
  temp: [33, 43],
  heart: [20, 200],
  hrv: [1, 250],
  resp: [5, 120],
  rumination: [0, 60],
  activity: [0, 100],
  feeding: [0, 60],
  steps: [0, 5000],
  distance: [0, 50000],
  ambientTemp: [-40, 70],
  humidity: [0, 100],
  ammonia: [0, 200],
  airQuality: [0, 500],
} as const satisfies Record<string, readonly [number, number]>

export const VITALS_CHANNELS = [
  'temp', 'heart', 'hrv', 'resp', 'rumination',
  'activity', 'feeding', 'steps', 'distance',
  'ambientTemp', 'humidity', 'ammonia', 'airQuality',
] as const
export type VitalsChannel = (typeof VITALS_CHANNELS)[number]

// ---------------------------------------------------------------------------
// Layer 5 risk bands (§III-D: Normal, Moderate, High, Critical)
// ---------------------------------------------------------------------------

export type RiskBand = 'normal' | 'moderate' | 'high' | 'critical'

export const BAND_ORDER: RiskBand[] = ['normal', 'moderate', 'high', 'critical']

export type BandThresholds = { normal: number; moderate: number; high: number; critical: number }

/**
 * Lower bound of each band on the 0..100 risk scale.
 *
 * These are DEFAULTS. `scripts/calibrate-thresholds.ts` replaces them with
 * values chosen so each band's measured operating characteristics match the
 * action it prescribes — Moderate is a watch list and may be noisy, High sends
 * a vet and is chosen at peak F1, Critical says isolate and is held to high
 * precision. Calibration runs on its own cohort, disjoint from the evaluation
 * cohort, so the reported metrics are not the ones the thresholds were fitted
 * to. The calibrated values ship inside `schmf.model.json` and are applied at
 * boot by `setBandThresholds`.
 */
export const BAND_THRESHOLDS: BandThresholds = { normal: 0, moderate: 35, high: 60, critical: 82 }

/**
 * Apply calibrated thresholds. Mutates in place so existing imports see them.
 *
 * Copies ONLY the four band keys. The calibrated payload also carries the
 * provenance of how each threshold was chosen, and a blind `Object.assign`
 * would smuggle that into an object other code iterates over as if every key
 * were a band.
 */
export function setBandThresholds(t: Partial<BandThresholds>) {
  for (const band of BAND_ORDER) {
    const v = t[band]
    if (typeof v === 'number' && Number.isFinite(v)) BAND_THRESHOLDS[band] = v
  }
}

export function riskBand(score: number): RiskBand {
  if (score >= BAND_THRESHOLDS.critical) return 'critical'
  if (score >= BAND_THRESHOLDS.high) return 'high'
  if (score >= BAND_THRESHOLDS.moderate) return 'moderate'
  return 'normal'
}

/** True when `next` is a worse band than `prev` — the escalation trigger. */
export function isEscalation(prev: RiskBand, next: RiskBand): boolean {
  return BAND_ORDER.indexOf(next) > BAND_ORDER.indexOf(prev)
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Deterministic pseudo-random from a seed — stable telemetry without flicker. */
export function seeded(seed: number) {
  let s = Math.floor(seed) % 2147483647
  if (s <= 0) s += 2147483646
  return () => {
    s = (s * 16807) % 2147483647
    return (s - 1) / 2147483646
  }
}

export const clamp = (v: number, min: number, max: number) =>
  Math.min(max, Math.max(min, v))

/**
 * NRC (1971) temperature-humidity index [6]. The single number the whole
 * environmental-compensation model keys off.
 */
export function thi(ambientTemp: number, humidity: number): number {
  return (
    1.8 * ambientTemp + 32 - (0.55 - 0.0055 * humidity) * (1.8 * ambientTemp - 26)
  )
}

/** Classical dairy heat-stress threshold [6]. Below this there is no heat load. */
export const THI_THRESHOLD = 72

/**
 * Heat-load slopes per THI unit above the threshold [7].
 * `preprocess.ts` subtracts exactly these to environment-correct a reading, so
 * the forward (sensor) and inverse (compensation) models are one definition.
 */
export const THI_SLOPE = {
  temp: 0.021, // °C per THI unit
  heart: 0.62, // bpm per THI unit
  resp: 1.45, // breaths/min per THI unit
  rumination: -0.22, // min/hr lost per THI unit
  activity: -0.35, // index points per THI unit
} as const

/** Heat load carried by a reading at this THI, per channel. */
export function heatLoad(thiValue: number) {
  const excess = Math.max(0, thiValue - THI_THRESHOLD)
  return {
    temp: THI_SLOPE.temp * excess,
    heart: THI_SLOPE.heart * excess,
    resp: THI_SLOPE.resp * excess,
    rumination: THI_SLOPE.rumination * excess,
    activity: THI_SLOPE.activity * excess,
  }
}

// ---------------------------------------------------------------------------
// Healthy baseline and the FMD prodrome signature
// ---------------------------------------------------------------------------

/**
 * Circadian feeding drive: the probability that a given epoch contains a
 * feeding bout. Cattle do not graze uniformly — they take discrete bouts
 * clustered around dawn and dusk, which is exactly why "feeding frequency" is
 * one of the paper's eight engineered features rather than a mean.
 *
 * Two Gaussians centred on 07:00 and 17:00 over a low background, integrating
 * to roughly 10-12 bouts per day for a healthy animal, in line with the
 * commonly reported grazing-bout counts for dairy cattle.
 */
export function feedingDrive(hourOfDay: number): number {
  const h = ((hourOfDay % 24) + 24) % 24
  // Wrap the distance so a bout at 23:30 is near a bout at 00:30.
  const dist = (centre: number) => {
    const d = Math.abs(h - centre)
    return Math.min(d, 24 - d)
  }
  const dawn = 0.62 * Math.exp(-(dist(7) ** 2) / (2 * 2.4 ** 2))
  const dusk = 0.58 * Math.exp(-(dist(17) ** 2) / (2 * 2.8 ** 2))
  return clamp(0.06 + dawn + dusk, 0, 0.95)
}

/** Minutes/hr of jaw activity inside and outside a feeding bout. */
export const FEEDING_BOUT_MINUTES = 31
export const FEEDING_IDLE_MINUTES = 1.6

/** Healthy adult-cattle baselines at THI < 72. */
export const BASELINE = {
  temp: 38.6,
  heart: 62,
  hrv: 68, // ms SDNN
  resp: 28,
  rumination: 25.7, // min/hr [4]
  activity: 58,
  feeding: 13, // min/hr
  steps: 118, // steps/hr
  distance: 92, // m/hr
} as const

/**
 * FMD prodrome signature, parameterised by severity `s` ∈ [0,1].
 *
 * Severity is anchored to the clinical picture at both ends and is CONTINUOUS
 * in between, which is what makes preclinical detection a meaningful question:
 *
 *   s = 0.0   healthy
 *   s = 0.5   clinical onset — core temperature reaches the 39.4 °C pyrexia
 *             threshold [1], the point a stockman would first see a sick animal
 *   s = 1.0   peak FMD fever, 41 °C [3]
 *
 * Everything below s = 0.5 is the *prodrome*: real, measurable, sub-threshold
 * physiology that no visual inspection would catch. That band is the entire
 * target of this system, so the ramp through it must be smooth rather than a
 * step onto a fixed febrile target.
 *
 * Heart and respiratory rate are DERIVED from the temperature rise via the
 * published fever-coupling coefficients [5], so the three signals stay
 * physiologically consistent instead of being three independent invented
 * offsets. The behavioural channels scale directly with severity.
 */
export const FEVER_ONSET_C = 39.4 // [1]
export const FEVER_PEAK_C = 41.0 // [3]
export const HR_BPM_PER_DEG_C = 7.2 // [5]
export const RR_BPM_PER_DEG_C = 1.4 // [5]
export const RUMINATION_DROP_FRAC = 0.609 // [4]

/**
 * Behavioural collapse fractions at full prodrome. FMD causes oral vesicles
 * (anorexia) and interdigital lesions (lameness) [3]; the literature describes
 * these qualitatively, so the magnitudes below are DOCUMENTED ASSUMPTIONS
 * chosen to be conservative relative to the cited rumination collapse.
 */
export const FEEDING_DROP_FRAC = 0.55
export const DISTANCE_DROP_FRAC = 0.6 // lameness
export const STEPS_DROP_FRAC = 0.5
export const HRV_DROP_FRAC = 0.42 // sympathetic drive during pyrexia
export const ACTIVITY_DROP = 30 // index points, lethargy

/** The FMD-attributable offset applied to a healthy animal at severity `s`. */
export function prodromeOffsets(baselineTemp: number, s: number) {
  const severity = clamp(s, 0, 1)
  if (severity <= 0) {
    return { dTemp: 0, dHeart: 0, dResp: 0, hrvMul: 1, rumMul: 1, feedMul: 1, stepMul: 1, distMul: 1, dActivity: 0 }
  }
  // Target temperature at full expression of THIS severity, then scaled by
  // severity so the rise is continuous from zero rather than jumping straight
  // to the pyrexia threshold. At s = 0.5 this lands exactly on 39.4 °C.
  const targetTemp = FEVER_ONSET_C + severity * (FEVER_PEAK_C - FEVER_ONSET_C)
  const dTemp = Math.max(0, severity * (targetTemp - baselineTemp))
  return {
    dTemp,
    dHeart: HR_BPM_PER_DEG_C * dTemp,
    dResp: RR_BPM_PER_DEG_C * dTemp,
    hrvMul: 1 - HRV_DROP_FRAC * severity,
    rumMul: 1 - RUMINATION_DROP_FRAC * severity,
    feedMul: 1 - FEEDING_DROP_FRAC * severity,
    stepMul: 1 - STEPS_DROP_FRAC * severity,
    distMul: 1 - DISTANCE_DROP_FRAC * severity,
    dActivity: -ACTIVITY_DROP * severity,
  }
}

// ---------------------------------------------------------------------------
// Sampling
// ---------------------------------------------------------------------------

export type SampleOptions = {
  /** Disease severity 0..1 (0 = healthy, 1 = peak FMD prodrome). */
  stress?: number
  /** Environmental context; defaults to a mild Indian-barn afternoon. */
  env?: Partial<Environment>
  /** GPS origin for the movement trajectory. */
  origin?: { lat: number; lon: number }
  /** Battery / signal, if the caller tracks device state itself. */
  battery?: number
  signal?: number
  /**
   * Monitoring epoch, used for the circadian feeding pattern (epoch % 24 is the
   * hour of day). Omit and the feeding drive is taken at its daily mean.
   */
  epoch?: number
}

/**
 * One realistic multi-sensor sample: healthy baseline → environmental heat load
 * → FMD prodrome offsets → sensor noise. Deterministic in `seed`.
 */
export function sampleVitals(seed: number, opts: SampleOptions | number = {}): Vitals {
  // Back-compat: sampleVitals(seed, stress)
  const o: SampleOptions = typeof opts === 'number' ? { stress: opts } : opts
  const stress = clamp(o.stress ?? 0, 0, 1)
  const r = seeded(seed)
  const wobble = (base: number, amp: number) => base + (r() - 0.5) * amp

  const ambientTemp = o.env?.ambientTemp ?? +wobble(27, 6).toFixed(1)
  const humidity = o.env?.humidity ?? Math.round(wobble(64, 16))
  const thiValue = thi(ambientTemp, humidity)
  const load = heatLoad(thiValue)

  const p = prodromeOffsets(BASELINE.temp, stress)

  // Amplitudes reproduce published dispersions where known — e.g. rumination
  // amp 7 gives SD 7/√12 = 2.02 min/hr, matching Džermeikaitė et al. [4].
  const temp = wobble(BASELINE.temp + load.temp + p.dTemp, 0.3)
  const heart = wobble(BASELINE.heart + load.heart + p.dHeart, 6)
  const resp = wobble(BASELINE.resp + load.resp + p.dResp, 4)
  const rumination = wobble((BASELINE.rumination + load.rumination) * p.rumMul, 7)
  const activity = wobble(BASELINE.activity + load.activity + p.dActivity, 12)

  const origin = o.origin ?? { lat: 12.9716, lon: 77.5946 } // Bangalore
  const distance = Math.max(0, wobble(BASELINE.distance * p.distMul, 30))
  // Trajectory: displace the animal from its origin proportional to how far it
  // actually walked this hour (1 deg lat ≈ 111 km).
  const bearing = r() * Math.PI * 2
  const degPerM = 1 / 111_320

  return {
    t: Date.now(),
    temp: +temp.toFixed(2),
    heart: Math.round(clamp(heart, 20, 200)),
    hrv: +clamp(wobble(BASELINE.hrv * p.hrvMul, 14), 5, 200).toFixed(1),
    resp: Math.round(clamp(resp, 5, 120)),
    rumination: Math.round(clamp(rumination, 0, 60)),
    activity: Math.round(clamp(activity, 0, 100)),
    feeding: (() => {
      // Bout occurrence scales with the disease's appetite suppression, so a
      // prodromal animal takes both fewer and shorter bouts — the two effects
      // the "feeding frequency" and "rumination duration" features separate.
      const drive = (o.epoch === undefined ? 0.36 : feedingDrive(o.epoch)) * p.feedMul
      const inBout = r() < drive
      const minutes = inBout
        ? wobble(FEEDING_BOUT_MINUTES * p.feedMul, 14)
        : wobble(FEEDING_IDLE_MINUTES, 2.4)
      return Math.round(clamp(minutes, 0, 60))
    })(),
    steps: Math.round(Math.max(0, wobble(BASELINE.steps * p.stepMul, 40))),
    distance: +distance.toFixed(1),
    lat: +(origin.lat + Math.cos(bearing) * distance * degPerM).toFixed(6),
    lon: +(origin.lon + Math.sin(bearing) * distance * degPerM).toFixed(6),
    ambientTemp,
    humidity: Math.round(clamp(humidity, 0, 100)),
    ammonia: +clamp(wobble((o.env?.ammonia ?? 11) + stress * 4, 3), 0, 100).toFixed(1),
    airQuality: Math.round(clamp(o.env?.airQuality ?? wobble(48, 24), 0, 500)),
    battery: Math.round(clamp(o.battery ?? wobble(84, 4), 0, 100)),
    signal: Math.round(clamp(o.signal ?? wobble(92 - stress * 12, 6), 0, 100)),
  }
}

// ---------------------------------------------------------------------------
// Clinical risk index
// ---------------------------------------------------------------------------

/**
 * Composite clinical risk 0..100 — the deterministic, fully explainable signal
 * that sits beside the learned Intelligence Layer score.
 *
 * Takes ENVIRONMENT-CORRECTED channel values. Splitting it this way matters:
 * the preprocessing layer is the one and only place the heat load is removed,
 * so anything downstream that compensates again would subtract it twice and
 * silently invert the very effect it is meant to cancel. Callers holding a raw
 * reading should use `riskScore` below, which does the correction for them.
 */
export function clinicalIndex(v: {
  temp: number
  heart: number
  resp: number
  rumination: number
  activity: number
  feeding: number
}): number {
  const tempF = Math.max(0, (v.temp - 38.8) / 1.8)
  const hrF = Math.max(0, (v.heart - 72) / 30)
  const respF = Math.max(0, (v.resp - 32) / 16)
  const rumF = Math.max(0, (BASELINE.rumination - v.rumination) / 15.66)
  const actF = Math.max(0, (55 - v.activity) / 45)
  const feedF = Math.max(0, (BASELINE.feeding - v.feeding) / (BASELINE.feeding * FEEDING_DROP_FRAC))
  const raw =
    tempF * 0.31 + hrF * 0.2 + respF * 0.14 + rumF * 0.15 + actF * 0.1 + feedF * 0.1
  return Math.round(Math.min(1, raw) * 100)
}

/**
 * Clinical risk from a RAW reading: removes the environmental heat load first,
 * then scores. Use this when you hold telemetry that has not been through the
 * preprocessing layer — an ad-hoc `/ai/predict` call, for instance.
 */
export function riskScore(v: Vitals): number {
  const load = heatLoad(thi(v.ambientTemp, v.humidity))
  return clinicalIndex({
    temp: v.temp - load.temp,
    heart: v.heart - load.heart,
    resp: v.resp - load.resp,
    rumination: v.rumination - load.rumination,
    activity: v.activity - load.activity,
    feeding: v.feeding,
  })
}
