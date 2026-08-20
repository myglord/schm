/**
 * The SCHMF pipeline — every telemetry sample flows through here exactly once,
 * whether it arrived from a physical collar, the standalone fleet simulator or
 * the built-in demo simulator. All five layers of the paper run in order:
 *
 *   Layer 1  the reading arrives, fully populated or with channels missing
 *   Layer 2  link telemetry updates the device and its gateway
 *   Layer 3  Kalman imputation → THI compensation → IQR gate → EWMA
 *   Layer 4  8 engineered features → LSTM autoencoder + Isolation Forest → fusion
 *   Layer 5  banding, escalation, alert dispatch, live broadcast
 *
 * Keeping this as one function is deliberate. A second ingestion path would
 * eventually diverge — different smoothing, a different risk formula — and the
 * console would show two different truths for the same animal.
 */
import { prisma } from '../../db.js'
import {
  clinicalIndex,
  isEscalation,
  riskBand,
  type RiskBand,
} from '../../domain/telemetry.js'
import type { RawSample } from '../../domain/preprocess.js'
import { hub } from '../../realtime/hub.js'
import { pipelines, WARMUP_EPOCHS } from '../ai/schmf.js'
import { classifyReading } from '../ai/model.js'
import { dispatchAlert } from '../alerts/notify.js'
import { logger } from '../../logger.js'

/**
 * A telemetry reading as transmitted. Every sensor channel is optional: a real
 * collar drops channels when a sensor fails or a packet is truncated, and the
 * preprocessing layer exists precisely to cope with that. Only what the device
 * actually measured should be sent — do not fill gaps with zeroes, or the
 * Kalman filter will faithfully track the zeroes.
 */
export type Reading = {
  temp?: number
  heart?: number
  hrv?: number
  resp?: number
  rumination?: number
  activity?: number
  feeding?: number
  steps?: number
  distance?: number
  lat?: number
  lon?: number
  ambientTemp?: number
  humidity?: number
  ammonia?: number
  airQuality?: number
  battery?: number
  signal?: number
}

/** Layer 2 link metadata a device may report alongside its reading. */
export type LinkReport = {
  gatewayId?: string
  rssi?: number
  snr?: number
  spreadingFactor?: number
  /** Readings still buffered on the device after this one. */
  queueDepth?: number
  /** Transmit airtime of this uplink, ms. */
  airtimeMs?: number
}

export type IngestResult = {
  risk: number
  band: RiskBand
  clinical: number
  intelligence: {
    ready: boolean
    warmupRemaining: number
    sLstm: number | null
    sIforest: number | null
    sFused: number | null
  }
  preprocessing: { thi: number; imputed: string[]; rejected: string[] }
  ml: ReturnType<typeof classifyReading>
  alert: unknown | null
}

export async function ingestReading(params: {
  deviceId: string
  farmId: string
  animalId: string
  reading: Reading
  link?: LinkReport
  at?: Date
}): Promise<IngestResult> {
  const { deviceId, farmId, animalId, reading, link } = params
  const at = params.at ?? new Date()

  const animal = await prisma.animal.findFirst({
    where: { id: animalId, farmId },
    select: { id: true, name: true, band: true },
  })
  if (!animal) throw new Error(`Unknown animal ${animalId} for farm ${farmId}`)

  // --- Layers 3 & 4 ---------------------------------------------------------
  const sample: RawSample = { t: at.getTime(), ...reading }
  const pipeline = pipelines.get(animalId)
  const { processed, score } = pipeline.push(sample)

  // The clinical index reads the CLEANED values and does not re-compensate —
  // the heat load was already removed by the preprocessing layer.
  const clinical = clinicalIndex(processed.values)

  // --- Layer 5 · decide -----------------------------------------------------
  // Until the Intelligence Layer has enough history to score, the deterministic
  // clinical index carries the animal on its own. Falling back like this is
  // what keeps a freshly-tagged animal monitored rather than invisible.
  const risk = score ? score.risk : clinical
  const band = riskBand(risk)

  // The supervised per-reading classifier runs alongside as a second opinion —
  // it needs no history, so it is available during warm-up too.
  const ml = classifyReading({
    temp: processed.values.temp,
    heart: processed.values.heart,
    resp: processed.values.resp,
    rumination: processed.values.rumination,
  })

  // --- persist --------------------------------------------------------------
  // Round to each sensor's actual resolution before it leaves the pipeline.
  // The filters produce full-precision floats, but a temperature carried to
  // fifteen decimal places is fifteen decimal places of noise — and it reaches
  // the database, the API and the console exactly as stored, so every consumer
  // would otherwise have to re-round it and they would not agree.
  const v = {
    temp: +processed.values.temp.toFixed(2),
    heart: Math.round(processed.values.heart),
    hrv: +processed.values.hrv.toFixed(1),
    resp: Math.round(processed.values.resp),
    rumination: Math.round(processed.values.rumination),
    activity: Math.round(processed.values.activity),
    feeding: Math.round(processed.values.feeding),
    steps: Math.round(processed.values.steps),
    distance: +processed.values.distance.toFixed(1),
    ambientTemp: +processed.values.ambientTemp.toFixed(1),
    humidity: Math.round(processed.values.humidity),
    ammonia: +processed.values.ammonia.toFixed(1),
    airQuality: Math.round(processed.values.airQuality),
  }

  await prisma.vitals.create({
    data: {
      animalId,
      t: at,
      ...v,
      lat: reading.lat ?? null,
      lon: reading.lon ?? null,
      thi: processed.thi,
      imputed: processed.imputed.join(','),
      rejected: processed.outliers.join(','),
      sLstm: score?.sLstm ?? null,
      sIforest: score?.sIforest ?? null,
      sFused: score?.sFused ?? null,
      clinical,
      risk,
      battery: Math.round(reading.battery ?? 100),
      signal: Math.round(reading.signal ?? 100),
    },
  })

  await prisma.animal.update({
    where: { id: animalId },
    data: {
      risk,
      band,
      lastTemp: v.temp,
      lastHeart: v.heart,
      lastSeenAt: at,
    },
  })

  // --- Layer 2 · link + gateway bookkeeping ---------------------------------
  await updateLink(deviceId, farmId, reading, link, at)

  // --- Layer 5 · escalate ---------------------------------------------------
  let raisedAlert: unknown = null
  if (isEscalation(animal.band, band) && (band === 'high' || band === 'critical')) {
    raisedAlert = await dispatchAlert({
      farmId,
      animalId,
      animalName: animal.name,
      band,
      previousBand: animal.band,
      risk,
      clinical,
      reading: processed.values,
      intelligence: score,
      ml,
    })
  }

  hub.publish(farmId, {
    type: 'vitals',
    farmId,
    animalId,
    risk,
    band,
    vitals: {
      t: at.getTime(),
      ...v,
      lat: reading.lat ?? null,
      lon: reading.lon ?? null,
      thi: processed.thi,
      imputed: processed.imputed,
      rejected: processed.outliers,
      clinical,
      intelligence: score,
      ml,
    },
  })

  return {
    risk,
    band,
    clinical,
    intelligence: {
      ready: pipeline.ready,
      warmupRemaining: pipeline.ready ? 0 : Math.max(0, WARMUP_EPOCHS - pipeline.sequenceLength),
      sLstm: score?.sLstm ?? null,
      sIforest: score?.sIforest ?? null,
      sFused: score?.sFused ?? null,
    },
    preprocessing: { thi: processed.thi, imputed: processed.imputed, rejected: processed.outliers },
    ml,
    alert: raisedAlert,
  }
}

/**
 * Update the device heartbeat and roll the reading up into its gateway.
 *
 * Failures here are logged and swallowed: a bookkeeping problem on the
 * communication layer must never lose a health reading that has already been
 * persisted and scored.
 */
async function updateLink(
  deviceId: string,
  farmId: string,
  reading: Reading,
  link: LinkReport | undefined,
  at: Date,
) {
  try {
    const device = await prisma.device.update({
      where: { id: deviceId },
      data: {
        status: 'online',
        battery: Math.round(reading.battery ?? 100),
        signal: Math.round(reading.signal ?? 100),
        lastSeenAt: at,
        ...(link?.gatewayId ? { gatewayId: link.gatewayId } : {}),
        ...(link?.rssi !== undefined ? { rssi: Math.round(link.rssi) } : {}),
        ...(link?.snr !== undefined ? { snr: link.snr } : {}),
        ...(link?.spreadingFactor !== undefined ? { spreadingFactor: link.spreadingFactor } : {}),
        ...(link?.queueDepth !== undefined ? { queueDepth: link.queueDepth } : {}),
        ...(link?.airtimeMs !== undefined ? { airtimeMs: { increment: Math.round(link.airtimeMs) } } : {}),
      },
      select: { gatewayId: true },
    })

    const gatewayId = link?.gatewayId ?? device.gatewayId
    if (!gatewayId) return

    const gateway = await prisma.gateway.update({
      where: { id: gatewayId },
      data: {
        status: 'online',
        lastSeenAt: at,
        packetsIn: { increment: 1 },
        ...(link?.queueDepth !== undefined ? { queuedReadings: link.queueDepth } : {}),
      },
      select: { id: true, name: true, status: true },
    })
    hub.publish(farmId, {
      type: 'gateway',
      farmId,
      gatewayId: gateway.id,
      status: 'online',
      queued: link?.queueDepth ?? 0,
    })
  } catch (e) {
    logger.warn('Link bookkeeping failed', { deviceId, message: (e as Error).message })
  }
}
