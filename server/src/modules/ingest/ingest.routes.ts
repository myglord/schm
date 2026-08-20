/**
 * Device telemetry ingestion — the boundary between the Communication Layer and
 * the cloud. Authenticated with the device API key in `X-Device-Key`: this is
 * the endpoint a physical collar POSTs to, and devices are first-class
 * principals with no user JWT involved.
 */
import { Router } from 'express'
import { z } from 'zod'
import { prisma } from '../../db.js'
import { asyncHandler } from '../../http/async.js'
import { validate } from '../../http/middleware/validate.js'
import { hashToken } from '../auth/tokens.js'
import { unauthorized, badRequest } from '../../http/errors.js'
import { ingestReading } from './ingest.service.js'

export const ingestRouter = Router()

async function authDevice(req: import('express').Request) {
  const key = req.header('x-device-key')
  if (!key) throw unauthorized('Missing X-Device-Key header')
  const device = await prisma.device.findUnique({ where: { keyHash: hashToken(key) } })
  if (!device) throw unauthorized('Unknown device key')
  return device
}

/**
 * Every sensor channel is OPTIONAL.
 *
 * That is not laxity — it is the contract the preprocessing layer is built
 * around. A collar with a failed thermistor, a truncated LoRa frame, or a
 * bolus that missed its BLE window should send what it has and omit the rest.
 * The Kalman filter reconstructs the gap. A device that pads missing channels
 * with zeroes instead would have those zeroes faithfully tracked as real
 * physiology, which is far worse than the gap.
 */
const readingSchema = z.object({
  animalId: z.string().optional(), // defaults to the device's bound animal
  ts: z.string().datetime().optional(),

  // physiological
  temp: z.number().min(30).max(45).optional(),
  heart: z.number().min(20).max(200).optional(),
  hrv: z.number().min(1).max(250).optional(),
  resp: z.number().min(5).max(120).optional(),
  rumination: z.number().min(0).max(60).optional(),

  // behavioural
  activity: z.number().min(0).max(100).optional(),
  feeding: z.number().min(0).max(60).optional(),
  steps: z.number().min(0).max(5000).optional(),
  distance: z.number().min(0).max(50000).optional(),
  lat: z.number().min(-90).max(90).optional(),
  lon: z.number().min(-180).max(180).optional(),

  // environmental
  ambientTemp: z.number().min(-40).max(70).optional(),
  humidity: z.number().min(0).max(100).optional(),
  ammonia: z.number().min(0).max(200).optional(),
  airQuality: z.number().min(0).max(500).optional(),

  // housekeeping
  battery: z.number().min(0).max(100).optional(),
  signal: z.number().min(0).max(100).optional(),

  // Layer 2 link report
  link: z
    .object({
      gatewayId: z.string().optional(),
      rssi: z.number().min(-150).max(0).optional(),
      snr: z.number().min(-30).max(30).optional(),
      spreadingFactor: z.number().int().min(7).max(12).optional(),
      queueDepth: z.number().int().min(0).max(10000).optional(),
      airtimeMs: z.number().min(0).max(60000).optional(),
    })
    .optional(),
})

type ReadingBody = z.infer<typeof readingSchema>

/** Split the wire payload into the reading and its routing metadata. */
function unpack(body: ReadingBody) {
  const { animalId, ts, link, ...reading } = body
  return { animalId, ts, link, reading }
}

// POST /ingest/telemetry — a single reading.
ingestRouter.post(
  '/telemetry',
  validate({ body: readingSchema }),
  asyncHandler(async (req, res) => {
    const device = await authDevice(req)
    const { animalId: bodyAnimal, ts, link, reading } = unpack(req.body as ReadingBody)
    const animalId = bodyAnimal ?? device.animalId
    if (!animalId) throw badRequest('Device is not bound to an animal; provide animalId')

    const result = await ingestReading({
      deviceId: device.id,
      farmId: device.farmId,
      animalId,
      reading,
      link,
      at: ts ? new Date(ts) : undefined,
    })
    res.status(202).json({ accepted: true, ...result })
  }),
)

/**
 * POST /ingest/telemetry/batch — store-and-forward replay.
 *
 * A collar that lost its gateway buffers readings locally and flushes them here
 * when the link returns. Readings are replayed in TIMESTAMP ORDER, not the
 * order they happen to arrive in: the Kalman filter, the EWMA and the LSTM are
 * all stateful and causal, so feeding them a shuffled backlog would corrupt
 * every score derived from it.
 */
ingestRouter.post(
  '/telemetry/batch',
  validate({ body: z.object({ readings: z.array(readingSchema).min(1).max(500) }) }),
  asyncHandler(async (req, res) => {
    const device = await authDevice(req)
    const readings = (req.body as { readings: ReadingBody[] }).readings

    const ordered = [...readings].sort((a, b) => {
      const ta = a.ts ? Date.parse(a.ts) : 0
      const tb = b.ts ? Date.parse(b.ts) : 0
      return ta - tb
    })

    let accepted = 0
    let skipped = 0
    for (const r of ordered) {
      const { animalId: bodyAnimal, ts, link, reading } = unpack(r)
      const animalId = bodyAnimal ?? device.animalId
      if (!animalId) {
        skipped++
        continue
      }
      await ingestReading({
        deviceId: device.id,
        farmId: device.farmId,
        animalId,
        reading,
        link,
        at: ts ? new Date(ts) : undefined,
      })
      accepted++
    }
    res.status(202).json({ accepted, skipped, replayedInOrder: true })
  }),
)
