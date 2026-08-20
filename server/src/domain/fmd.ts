/**
 * FMD progression and cohort generation — the experimental substrate for
 * §IV-A ("simulated FMD progression scenarios combined with physiological and
 * behavioural datasets").
 *
 * ⚠ WHY THIS IS SIMULATED, AND WHAT THAT COSTS
 * No public dataset of FMD-labelled cattle *vitals* exists. The open FMD cattle
 * datasets (e.g. Zenodo 7779246) are lesion photographs, and the large Kaggle
 * livestock-disease tables carry management labels whose vitals do not separate
 * (every disease sits at ≈38.5 °C). So the disease trajectory here is generated
 * from a literature-parameterised progression model rather than observed. Every
 * number the evaluation reports is therefore a measurement of how well the
 * pipeline recovers a *known, cited* physiological signature buried in realistic
 * sensor noise, missingness and weather — NOT a clinical validation. Any claim
 * made from these figures must carry that caveat.
 *
 * What IS real: the healthy baselines are sampled from the Kaggle cattle
 * dataset, the noise dispersions reproduce published SDs, the rumination
 * collapse is the measured −60.91 % of Džermeikaitė et al., the pyrexia range
 * is Ranjan et al. / Merck / NADIS, and the weather model produces genuine
 * heat-stress episodes that the detector has to survive.
 */

import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

import {
  BASELINE,
  clamp,
  sampleVitals,
  seeded,
  thi,
  type Environment,
  type Vitals,
} from './telemetry.js'

const __dirname = dirname(fileURLToPath(import.meta.url))
const BASELINE_CSV = join(__dirname, '..', '..', 'prisma', 'data', 'cattle_health_baseline.csv')

// ---------------------------------------------------------------------------
// Disease trajectory
// ---------------------------------------------------------------------------

export type Infection = {
  /** Epoch the animal is infected. */
  tInfect: number
  /**
   * Epoch clinical signs become visible — the moment a stockman would notice.
   * Defined as severity crossing 0.5, i.e. core temperature reaching the
   * 39.4 °C pyrexia threshold.
   */
  tClinical: number
  /** Logistic steepness, in epochs. */
  k: number
  /** Severity plateau after the disease is fully expressed. */
  peak: number
}

/**
 * Incubation in cattle is 2–14 days (Merck), commonly 3–5. At 24 epochs per
 * simulated day that is 72–120 epochs from infection to visible signs.
 */
export const INCUBATION_MIN = 72
export const INCUBATION_MAX = 120

/**
 * Prodrome steepness. k = 24 puts severity at 0.05 / 0.12 / 0.27 at 72 / 48 /
 * 24 epochs before clinical onset — a sub-threshold ramp that is invisible to
 * the eye but present in the telemetry, which is precisely the regime the
 * paper's 48–72 h early-warning claim lives in.
 */
export const PRODROME_K = 24

export function planInfection(rand: () => number, horizon: number): Infection {
  const incubation = Math.round(INCUBATION_MIN + rand() * (INCUBATION_MAX - INCUBATION_MIN))
  // Infect early enough that clinical onset falls inside the observation window
  // with room to spare, otherwise the detection-delay measurement is censored.
  const latestClinical = horizon - 24
  const tClinical = Math.round(incubation + rand() * Math.max(1, latestClinical - incubation))
  return {
    tInfect: tClinical - incubation,
    tClinical,
    k: PRODROME_K,
    peak: 0.9 + rand() * 0.1,
  }
}

/**
 * Severity at an epoch.
 *
 * Two pieces, joined so that severity is exactly 0 at infection and exactly 0.5
 * at clinical onset — the anchors `prodromeOffsets` is calibrated against, so
 * "clinical onset" in the ground truth really is the epoch core temperature
 * reaches the 39.4 °C pyrexia threshold.
 *
 *   preclinical   a logistic ramp, rescaled onto [0, 0.5] across the incubation
 *   clinical      saturating exponential approach to the animal's peak
 */
export function severityAt(inf: Infection | null, epoch: number): number {
  if (!inf || epoch <= inf.tInfect) return 0
  const logistic = (x: number) => 1 / (1 + Math.exp(-x / inf.k))

  if (epoch <= inf.tClinical) {
    const s0 = logistic(inf.tInfect - inf.tClinical)
    const span = 0.5 - s0
    if (span <= 0) return 0.5
    return clamp(0.5 * ((logistic(epoch - inf.tClinical) - s0) / span), 0, 0.5)
  }
  const progress = 1 - Math.exp(-(epoch - inf.tClinical) / inf.k)
  return clamp(0.5 + (inf.peak - 0.5) * progress, 0, 1)
}

// ---------------------------------------------------------------------------
// Weather
// ---------------------------------------------------------------------------

/**
 * Diurnal weather over a tropical barn: a daily temperature sine with humidity
 * running anti-phase, plus a slow multi-day swing. Afternoons routinely push
 * THI past the 72 heat-stress threshold, so the environmental-compensation step
 * has real work to do — and the false-alarm rate measured in the evaluation
 * genuinely reflects whether that step works.
 */
export function weatherAt(epoch: number, rand: () => number): Environment {
  const hour = epoch % 24
  const day = Math.floor(epoch / 24)
  const diurnal = Math.sin(((hour - 9) / 24) * 2 * Math.PI) // peaks ~15:00
  const seasonal = Math.sin((day / 11) * 2 * Math.PI) * 2.5
  const ambientTemp = 27 + diurnal * 7 + seasonal + (rand() - 0.5) * 1.5
  const humidity = clamp(66 - diurnal * 18 + (rand() - 0.5) * 6, 25, 98)
  return {
    ambientTemp: +ambientTemp.toFixed(1),
    humidity: Math.round(humidity),
    ammonia: +(9 + rand() * 6).toFixed(1),
    airQuality: Math.round(35 + rand() * 60),
  }
}

// ---------------------------------------------------------------------------
// Cohort generation
// ---------------------------------------------------------------------------

export type CohortAnimal = {
  id: string
  infected: boolean
  infection: Infection | null
  /** This animal's own healthy offsets — cattle are not identical. */
  offsets: { temp: number; heart: number; hrv: number; resp: number; rumination: number }
}

export type EpochSample = {
  epoch: number
  /** The reading a collar would transmit — with channels dropped as configured. */
  raw: Partial<Vitals> & { t: number }
  /** Ground truth, for scoring only. Never visible to the pipeline. */
  truth: { severity: number; clinical: boolean; infected: boolean }
}

export type CohortOptions = {
  animals: number
  /** Fraction of the cohort that gets infected. */
  infectedFraction: number
  /** Epochs to simulate per animal. */
  horizon: number
  seed: number
  /** Probability any given channel is missing in any given sample. */
  dropoutRate?: number
  /** Probability a sample is corrupted into a wild spike (sensor fault). */
  faultRate?: number
  /**
   * Where each animal's individual healthy baseline comes from.
   *
   *  'dataset' (default) — drawn from real rows in cattle_health_baseline.csv,
   *      so the spread between animals is the published spread rather than a
   *      range someone picked.
   *  'model' — drawn from the hard-coded ranges. Kept so the dependence on the
   *      dataset can itself be ablated.
   *
   * See `loadHealthyBaselines` for what "real" does and does not mean here.
   */
  baselineSource?: 'dataset' | 'model'
}

/**
 * Real per-animal baselines from `cattle_health_baseline.csv`.
 *
 * ⚠ READ THIS BEFORE TREATING IT AS REAL DATA. `npm run validate:real` audits
 * this file and finds its four channels mutually uncorrelated across 15,000
 * rows (largest |r| = 0.027, sampling noise 0.008) while 14 % of rows sit above
 * the pyrexia threshold. Real physiology is coupled — febrile animals are
 * tachycardic — so the rows are NOT real joint observations; each channel was
 * sampled independently from what are plausibly real marginal distributions.
 *
 * That constrains what they can honestly be used for. Using a whole row as an
 * animal's baseline imports realistic per-channel DISPERSION, which is a real
 * improvement over invented ranges. It does not import realistic covariance,
 * because there is none to import. The physiological coupling in this
 * simulation therefore still comes from the cited fever-response model, not
 * from the dataset, and the file is filtered to a plausible resting envelope
 * first so that "healthy baseline" does not silently include febrile rows.
 */
const HEALTHY_ENVELOPE = {
  temp: [37.5, 39.0],
  heart: [40, 90],
  resp: [15, 40],
  rumination: [12, Infinity],
} as const

let healthyRowCache: Array<{ temp: number; heart: number; resp: number; rumination: number }> | null = null

export function loadHealthyBaselines() {
  if (healthyRowCache) return healthyRowCache
  const out: Array<{ temp: number; heart: number; resp: number; rumination: number }> = []
  try {
    const lines = readFileSync(BASELINE_CSV, 'utf8').trim().split('\n')
    lines.shift()
    for (const line of lines) {
      const [temp, heart, resp, rumination] = line.split(',').map(Number)
      if (![temp, heart, resp, rumination].every(Number.isFinite)) continue
      if (temp < HEALTHY_ENVELOPE.temp[0] || temp > HEALTHY_ENVELOPE.temp[1]) continue
      if (heart < HEALTHY_ENVELOPE.heart[0] || heart > HEALTHY_ENVELOPE.heart[1]) continue
      if (resp < HEALTHY_ENVELOPE.resp[0] || resp > HEALTHY_ENVELOPE.resp[1]) continue
      if (rumination < HEALTHY_ENVELOPE.rumination[0]) continue
      out.push({ temp, heart, resp, rumination })
    }
  } catch {
    // Dataset missing — fall back to the model ranges rather than failing.
  }
  healthyRowCache = out
  return out
}

/** Deterministically build a cohort's roster. */
export function buildCohort(opts: CohortOptions): CohortAnimal[] {
  const rand = seeded(opts.seed)
  const out: CohortAnimal[] = []
  const nInfected = Math.round(opts.animals * opts.infectedFraction)

  const useDataset = (opts.baselineSource ?? 'dataset') === 'dataset'
  const realRows = useDataset ? loadHealthyBaselines() : []

  for (let i = 0; i < opts.animals; i++) {
    const infected = i < nInfected

    // Each animal's own healthy set-point, expressed as an offset from the
    // population baseline. Drawn from a real row where possible, so the spread
    // between animals is the dataset's spread rather than a guessed range.
    let offsets: CohortAnimal['offsets']
    if (realRows.length) {
      const row = realRows[Math.floor(rand() * realRows.length)]
      offsets = {
        temp: row.temp - BASELINE.temp,
        heart: row.heart - BASELINE.heart,
        resp: row.resp - BASELINE.resp,
        rumination: row.rumination - BASELINE.rumination,
        // HRV is absent from the dataset, so it keeps a model-drawn offset.
        hrv: (rand() - 0.5) * 16,
      }
    } else {
      offsets = {
        temp: (rand() - 0.5) * 0.4,
        heart: (rand() - 0.5) * 10,
        hrv: (rand() - 0.5) * 16,
        resp: (rand() - 0.5) * 5,
        rumination: (rand() - 0.5) * 4,
      }
    }

    out.push({
      id: `SIM-${String(i).padStart(4, '0')}`,
      infected,
      infection: infected ? planInfection(rand, opts.horizon) : null,
      offsets,
    })
  }
  return out
}

/**
 * Generate one animal's full telemetry stream.
 *
 * Faults and dropouts are injected on purpose: a pipeline evaluated on clean
 * data would tell us nothing about whether the Kalman imputation and IQR gate
 * earn their place. `dropoutRate` removes channels entirely (radio loss, dead
 * sensor); `faultRate` replaces one with a wild value (bad contact, ADC glitch).
 */
export function* streamAnimal(
  animal: CohortAnimal,
  opts: CohortOptions,
  animalIndex: number,
): Generator<EpochSample> {
  const rand = seeded(opts.seed * 7919 + animalIndex * 104729 + 13)
  const dropout = opts.dropoutRate ?? 0.02
  const fault = opts.faultRate ?? 0.004
  const t0 = Date.UTC(2026, 0, 1)

  for (let epoch = 0; epoch < opts.horizon; epoch++) {
    const severity = severityAt(animal.infection, epoch)
    const env = weatherAt(epoch, rand)
    const v = sampleVitals(opts.seed + animalIndex * 7717 + epoch * 31, {
      stress: severity,
      env,
      epoch,
    })

    // Apply this animal's individual healthy offsets.
    v.temp = +(v.temp + animal.offsets.temp).toFixed(2)
    v.heart = Math.round(v.heart + animal.offsets.heart)
    v.hrv = +(v.hrv + animal.offsets.hrv).toFixed(1)
    v.resp = Math.round(v.resp + animal.offsets.resp)
    v.rumination = Math.round(clamp(v.rumination + animal.offsets.rumination, 0, 60))
    v.t = t0 + epoch * 3_600_000

    const raw: Partial<Vitals> & { t: number } = { ...v }

    // Sensor faults — a wild spike the IQR gate should reject.
    if (rand() < fault) {
      const ch = (['temp', 'heart', 'resp', 'rumination', 'activity'] as const)[Math.floor(rand() * 5)]
      const current = raw[ch] as number
      raw[ch] = (current * (rand() < 0.5 ? 0.25 : 3.5)) as never
    }
    // Channel dropouts — the Kalman filter should impute these.
    for (const ch of ['temp', 'heart', 'hrv', 'resp', 'rumination', 'activity', 'feeding', 'steps', 'distance'] as const) {
      if (rand() < dropout) delete raw[ch]
    }

    yield {
      epoch,
      raw,
      truth: {
        severity,
        clinical: animal.infection !== null && epoch >= animal.infection.tClinical,
        infected: animal.infected,
      },
    }
  }
}

/** Convenience: THI of a generated environment, for reporting. */
export function envThi(env: Environment): number {
  return thi(env.ambientTemp, env.humidity)
}

/** Healthy reference values, re-exported so scripts have one import site. */
export { BASELINE }
