/**
 * Client-side mirror of the server's telemetry domain.
 *
 * The band names, thresholds and colours defined here are the SAME four-level
 * ladder the server bands on (`server/src/domain/telemetry.ts`, §III-D of the
 * paper). The sampling helpers below exist only for the marketing preview and
 * the offline demo store — everything inside the console renders real
 * server-scored values pushed over the WebSocket.
 */

import { seeded } from './utils'

export type Vitals = {
  t: number // epoch ms

  // physiological
  temp: number // °C
  heart: number // bpm
  hrv: number // ms SDNN
  resp: number // breaths/min
  rumination: number // min/hr

  // behavioural
  activity: number // motion index 0-100
  feeding: number // min/hr
  steps: number // steps/hr
  distance: number // m/hr
  lat?: number
  lon?: number

  // environmental
  ambientTemp: number // °C
  humidity: number // %
  ammonia: number // ppm
  airQuality: number // AQI 0-500

  battery: number // %
  signal: number // %
}

// ---------------------------------------------------------------------------
// Risk bands — §III-D
// ---------------------------------------------------------------------------

export type RiskBand = 'normal' | 'moderate' | 'high' | 'critical'

export const BANDS: RiskBand[] = ['normal', 'moderate', 'high', 'critical']

/**
 * Band boundaries. The SERVER is authoritative — it ships calibrated
 * thresholds inside the model and every band the console displays is computed
 * there. These mirror the current calibration and are used only by the offline
 * demo store and the marketing preview, which have no server to ask.
 */
export const BAND_THRESHOLDS: Record<RiskBand, number> = {
  normal: 0,
  moderate: 31,
  high: 44,
  critical: 56,
}

export function riskBand(score: number): RiskBand {
  if (score >= BAND_THRESHOLDS.critical) return 'critical'
  if (score >= BAND_THRESHOLDS.high) return 'high'
  if (score >= BAND_THRESHOLDS.moderate) return 'moderate'
  return 'normal'
}

/**
 * One definition of how each band looks and what it means, used by every
 * surface — list chips, the 3D twin, alert rails, reports. Duplicating these
 * per page is how a console ends up showing amber in one place and red in
 * another for the same animal.
 */
export const BAND_META: Record<
  RiskBand,
  { label: string; hex: string; text: string; bg: string; border: string; ring: string; action: string }
> = {
  normal: {
    label: 'Normal',
    hex: '#26E0A6',
    text: 'text-vital',
    bg: 'bg-vital/10',
    border: 'border-vital/30',
    ring: 'ring-vital/30',
    action: 'No action needed.',
  },
  moderate: {
    label: 'Moderate',
    hex: '#FFB454',
    text: 'text-amber',
    bg: 'bg-amber/10',
    border: 'border-amber/30',
    ring: 'ring-amber/30',
    action: 'Watch closely; re-check at the next milking.',
  },
  high: {
    label: 'High',
    hex: '#FF5C4E',
    text: 'text-alert',
    bg: 'bg-alert/10',
    border: 'border-alert/30',
    ring: 'ring-alert/30',
    action: 'Veterinary examination recommended within 12 hours.',
  },
  critical: {
    label: 'Critical',
    hex: '#FF2D6F',
    text: 'text-danger',
    bg: 'bg-danger/10',
    border: 'border-danger/40',
    ring: 'ring-danger/40',
    action: 'Isolate now and call the veterinarian.',
  },
}

export type AlertSeverity = 'critical' | 'high' | 'moderate' | 'info'

export const SEVERITY_META: Record<AlertSeverity, { label: string; hex: string; text: string; ring: string; dot: string }> = {
  critical: { label: 'Critical', hex: '#FF2D6F', text: 'text-danger', ring: 'border-danger/50', dot: 'bg-danger' },
  high: { label: 'High', hex: '#FF5C4E', text: 'text-alert', ring: 'border-alert/40', dot: 'bg-alert' },
  moderate: { label: 'Moderate', hex: '#FFB454', text: 'text-amber', ring: 'border-amber/40', dot: 'bg-amber' },
  info: { label: 'Info', hex: '#7C8C9E', text: 'text-muted', ring: 'border-line', dot: 'bg-muted' },
}

// ---------------------------------------------------------------------------
// Demo sampling (marketing preview / offline store only)
// ---------------------------------------------------------------------------

/** Healthy adult-cattle baselines, mirroring the server's BASELINE. */
export const BASELINE = {
  temp: 38.6, heart: 62, hrv: 68, resp: 28, rumination: 25.7,
  activity: 58, feeding: 13, steps: 118, distance: 92,
}

/** A plausible multi-sensor sample. `stress` (0..1) walks toward the FMD prodrome. */
export function sampleVitals(seed: number, stress = 0): Vitals {
  const r = seeded(seed)
  const wobble = (base: number, amp: number) => base + (r() - 0.5) * amp
  // Severity 0.5 is clinical onset (39.4 °C) and 1.0 is peak fever (41 °C),
  // matching the server's prodrome model so the preview does not tell a
  // different story from the product.
  const target = 39.4 + stress * 1.6
  const dTemp = Math.max(0, stress * (target - BASELINE.temp))
  return {
    t: Date.now(),
    temp: +wobble(BASELINE.temp + dTemp, 0.3).toFixed(2),
    heart: Math.round(wobble(BASELINE.heart + 7.2 * dTemp, 6)),
    hrv: +wobble(BASELINE.hrv * (1 - 0.42 * stress), 14).toFixed(1),
    resp: Math.round(wobble(BASELINE.resp + 1.4 * dTemp, 4)),
    rumination: Math.round(wobble(BASELINE.rumination * (1 - 0.609 * stress), 7)),
    activity: Math.round(wobble(BASELINE.activity - 30 * stress, 12)),
    feeding: Math.round(Math.max(0, wobble(BASELINE.feeding * (1 - 0.55 * stress), 6))),
    steps: Math.round(Math.max(0, wobble(BASELINE.steps * (1 - 0.5 * stress), 40))),
    distance: +Math.max(0, wobble(BASELINE.distance * (1 - 0.6 * stress), 30)).toFixed(1),
    ambientTemp: +wobble(27, 6).toFixed(1),
    humidity: Math.round(wobble(64, 8)),
    ammonia: +wobble(11 + stress * 4, 3).toFixed(1),
    airQuality: Math.round(wobble(48, 24)),
    battery: Math.round(wobble(84, 4)),
    signal: Math.round(wobble(92 - stress * 12, 6)),
  }
}

/** NRC (1971) temperature-humidity index. */
export function thi(ambientTemp: number, humidity: number): number {
  return 1.8 * ambientTemp + 32 - (0.55 - 0.0055 * humidity) * (1.8 * ambientTemp - 26)
}

/** Composite clinical risk 0..100 — the client mirror of `clinicalIndex`. */
export function riskScore(v: Vitals): number {
  const excess = Math.max(0, thi(v.ambientTemp, v.humidity) - 72)
  const tempF = Math.max(0, (v.temp - 0.021 * excess - 38.8) / 1.8)
  const hrF = Math.max(0, (v.heart - 0.62 * excess - 72) / 30)
  const respF = Math.max(0, (v.resp - 1.45 * excess - 32) / 16)
  const rumF = Math.max(0, (BASELINE.rumination - 0.22 * excess - v.rumination) / 15.66)
  const actF = Math.max(0, (55 - 0.35 * excess - v.activity) / 45)
  const feedF = Math.max(0, (BASELINE.feeding - v.feeding) / (BASELINE.feeding * 0.55))
  const raw = tempF * 0.31 + hrF * 0.2 + respF * 0.14 + rumF * 0.15 + actF * 0.1 + feedF * 0.1
  return Math.round(Math.min(1, raw) * 100)
}
