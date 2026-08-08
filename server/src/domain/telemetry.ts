/**
 * Telemetry & risk engine — the server-side source of truth, ported 1:1 from
 * the frontend `src/lib/telemetry.ts` and `utils.ts`. Keeping the maths
 * identical means the live simulator and the mock frontend agree on every
 * risk score and band boundary.
 */

export type Vitals = {
  t: number // epoch ms
  temp: number // °C
  heart: number // bpm
  resp: number // breaths/min
  rumination: number // min/hr
  activity: number // motion index 0-100
  humidity: number // %
  ammonia: number // ppm
  battery: number // %
  signal: number // %
}

export type RiskBand = 'healthy' | 'watch' | 'high'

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

export function riskBand(score: number): RiskBand {
  if (score >= 68) return 'high'
  if (score >= 38) return 'watch'
  return 'healthy'
}

/** A realistic single vitals sample. `stress` (0..1) nudges toward FMD-like signature. */
export function sampleVitals(seed: number, stress = 0): Vitals {
  const r = seeded(seed)
  const wobble = (base: number, amp: number) => base + (r() - 0.5) * amp
  return {
    t: Date.now(),
    temp: +wobble(38.6 + stress * 1.9, 0.3).toFixed(2),
    heart: Math.round(wobble(62 + stress * 26, 6)),
    resp: Math.round(wobble(28 + stress * 16, 4)),
    // Healthy 25.70 ± 2.02 min/hr, falling 60.91 % at full prodrome → 10.04
    // (Džermeikaitė et al. 2022, PMC9503682). Amplitude 7 reproduces the
    // published SD, since a uniform ±3.5 has SD 7/√12 = 2.02.
    rumination: Math.round(wobble(25.7 - stress * 15.66, 7)),
    activity: Math.round(wobble(58 - stress * 30, 12)),
    humidity: Math.round(wobble(64, 8)),
    ammonia: +wobble(11 + stress * 9, 3).toFixed(1),
    battery: Math.round(wobble(84, 4)),
    signal: Math.round(wobble(92 - stress * 20, 6)),
  }
}

/** Composite risk score 0..100 derived from a vitals reading. */
export function riskScore(v: Vitals): number {
  const tempF = Math.max(0, (v.temp - 38.8) / 1.8) // fever
  const hrF = Math.max(0, (v.heart - 72) / 30)
  const respF = Math.max(0, (v.resp - 32) / 16)
  const rumF = Math.max(0, (25.7 - v.rumination) / 15.66) // drop in rumination (PMC9503682)
  const actF = Math.max(0, (55 - v.activity) / 45) // lethargy
  const raw = tempF * 0.34 + hrF * 0.22 + respF * 0.16 + rumF * 0.16 + actF * 0.12
  return Math.round(Math.min(1, raw) * 100)
}
