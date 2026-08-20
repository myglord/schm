/**
 * SCHMF Layer 5 — Decision Support and Early Warning (§III-D).
 *
 * Turns an anomaly score that has crossed a band boundary into an alert a human
 * will actually act on, and pushes it out over the channels the paper names:
 * the veterinary dashboard, the mobile app, and SMS.
 *
 * Two things this layer is careful about:
 *
 *  1. It alerts on ESCALATION, not on state. An animal sitting in the High band
 *     for two days is one alert, not two thousand. Without this the console
 *     would be unusable within a minute of the first sick animal.
 *
 *  2. It says WHY. Every alert carries the band, the fused score, the two
 *     detector scores that produced it, and the features the autoencoder failed
 *     hardest to reconstruct. An alert a vet cannot interrogate is an alert a
 *     vet will learn to ignore.
 */
import { prisma } from '../../db.js'
import { hub } from '../../realtime/hub.js'
import { logger } from '../../logger.js'
import { env } from '../../env.js'
import type { RiskBand, VitalsChannel } from '../../domain/telemetry.js'
import type { IntelligenceScore } from '../ai/schmf.js'

// ---------------------------------------------------------------------------
// Notification channels
// ---------------------------------------------------------------------------

export type NotificationChannel = 'dashboard' | 'mobile' | 'sms'

export type Notification = {
  channel: NotificationChannel
  farmId: string
  animalId: string
  band: RiskBand
  title: string
  body: string
}

/**
 * A channel driver. The dashboard driver is fully real — it pushes over the
 * live WebSocket. Mobile push and SMS are logged rather than sent: wiring them
 * to FCM and a telecom gateway is a credentials-and-contract exercise, not a
 * design question, and pretending otherwise by silently dropping them would
 * hide a gap. The seam is here and typed, so a real driver is a drop-in.
 */
export type ChannelDriver = (n: Notification) => Promise<void> | void

const drivers: Record<NotificationChannel, ChannelDriver> = {
  dashboard: (n) => {
    hub.publish(n.farmId, { type: 'notification', farmId: n.farmId, notification: n })
  },
  mobile: (n) => {
    logger.info('[notify:mobile] push not configured — would deliver', {
      animalId: n.animalId,
      band: n.band,
      title: n.title,
    })
  },
  sms: (n) => {
    logger.info('[notify:sms] gateway not configured — would deliver', {
      animalId: n.animalId,
      band: n.band,
      body: n.body.slice(0, 140),
    })
  },
}

/** Which channels each band reaches. Severity earns interruption. */
export const BAND_CHANNELS: Record<RiskBand, NotificationChannel[]> = {
  normal: [],
  moderate: ['dashboard'],
  high: ['dashboard', 'mobile'],
  critical: ['dashboard', 'mobile', 'sms'],
}

/** Register a real driver — e.g. an FCM sender wired up at boot. */
export function setChannelDriver(channel: NotificationChannel, driver: ChannelDriver) {
  drivers[channel] = driver
}

// ---------------------------------------------------------------------------
// Alert composition
// ---------------------------------------------------------------------------

const BAND_SEVERITY = {
  normal: 'info',
  moderate: 'moderate',
  high: 'high',
  critical: 'critical',
} as const

const BAND_ACTION: Record<RiskBand, string> = {
  normal: '',
  moderate: 'Watch closely; re-check at the next milking.',
  high: 'Veterinary examination recommended within 12 hours.',
  critical: 'Isolate the animal now and call the veterinarian. Notify the district officer if FMD is suspected.',
}

/** Human-readable names for the engineered features, for the alert body. */
const FEATURE_LABEL: Record<string, string> = {
  tempMean: 'body temperature',
  hrv: 'heart-rate variability',
  respFluct: 'respiration variability',
  activityIndex: 'activity',
  feedingFreq: 'feeding frequency',
  ruminationDur: 'rumination',
  movementDist: 'movement',
  envStress: 'heat load',
}

export type DispatchParams = {
  farmId: string
  animalId: string
  animalName: string
  band: RiskBand
  previousBand: RiskBand
  risk: number
  clinical: number
  reading: Record<VitalsChannel, number>
  intelligence: IntelligenceScore | null
  ml: { label: string; probability: number }
}

/**
 * Persist the alert, then fan it out. Returns the stored alert row.
 *
 * Note what the body contains: the physiological evidence in the units a vet
 * thinks in, then the model's reasoning, then the action. In that order,
 * because a vet who disagrees with the model still needs the numbers.
 */
export async function dispatchAlert(p: DispatchParams) {
  const intel = p.intelligence
  const topFeatures = intel?.featureError?.slice(0, 2).map((f) => FEATURE_LABEL[f.feature] ?? f.feature) ?? []

  const evidence = [
    `${p.reading.temp.toFixed(2)} °C`,
    `${Math.round(p.reading.heart)} bpm`,
    `rumination ${Math.round(p.reading.rumination)} min/hr`,
    `feeding ${Math.round(p.reading.feeding)} min/hr`,
  ].join(' · ')

  const reasoning = intel
    ? `Fused anomaly ${intel.sFused.toFixed(2)} (LSTM ${intel.sLstm.toFixed(2)}, iForest ${intel.sIforest.toFixed(2)})` +
      (topFeatures.length ? `, driven by ${topFeatures.join(' and ')}.` : '.')
    : `Intelligence Layer still warming up; scored on the clinical index (${p.clinical}/100).`

  const kind = intel && intel.sIforest > intel.sLstm && p.clinical < 30 ? 'anomaly' : 'fmd_risk'
  const title =
    kind === 'anomaly'
      ? `${p.animalName} is behaving unlike any healthy animal`
      : `${p.animalName} escalated to ${p.band} FMD risk`

  const body = [
    `${p.animalName} (${p.animalId}) moved ${p.previousBand} → ${p.band} at risk ${p.risk}/100.`,
    evidence,
    reasoning,
    BAND_ACTION[p.band],
  ]
    .filter(Boolean)
    .join(' ')

  const alert = await prisma.alert.create({
    data: {
      farmId: p.farmId,
      animalId: p.animalId,
      kind,
      severity: BAND_SEVERITY[p.band],
      title,
      body,
    },
  })

  hub.publish(p.farmId, { type: 'alert', farmId: p.farmId, alert })

  for (const channel of BAND_CHANNELS[p.band]) {
    if (channel === 'dashboard') continue // the alert event above already is the dashboard
    try {
      await drivers[channel]?.({ channel, farmId: p.farmId, animalId: p.animalId, band: p.band, title, body })
    } catch (e) {
      logger.warn(`Notification channel ${channel} failed`, { message: (e as Error).message })
    }
  }

  return alert
}

/** Raise an alert when a gateway stops reporting — the herd goes blind. */
export async function raiseGatewayOffline(farmId: string, gatewayId: string, name: string, devices: number) {
  const alert = await prisma.alert.create({
    data: {
      farmId,
      kind: 'gateway_offline',
      severity: 'high',
      title: `Gateway ${name} is offline`,
      body:
        `${devices} collar${devices === 1 ? '' : 's'} lost their uplink through ${gatewayId}. ` +
        `Devices are buffering readings locally and will replay them when the link returns, ` +
        `but live risk scoring for those animals is paused until then.`,
    },
  })
  hub.publish(farmId, { type: 'alert', farmId, alert })
  return alert
}

/** Exposed for the settings page — which channels are actually wired up. */
export function channelStatus() {
  return {
    dashboard: { configured: true, note: 'Live WebSocket push to the console.' },
    mobile: { configured: false, note: 'Set up an FCM service account to enable push.' },
    sms: {
      configured: false,
      note: `Set an SMS provider credential to enable. Currency/region: ${env.BILLING_CURRENCY}.`,
    },
  }
}
