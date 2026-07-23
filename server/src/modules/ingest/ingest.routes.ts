import { Router } from 'express'
import { z } from 'zod'
import { prisma } from '../../db.js'
import { asyncHandler } from '../../http/async.js'
import { validate } from '../../http/middleware/validate.js'
import { hashToken } from '../auth/tokens.js'
import { unauthorized, badRequest } from '../../http/errors.js'
import { ingestReading } from './ingest.service.js'

export const ingestRouter = Router()

/**
 * Device telemetry ingestion. Authenticated with the device API key in the
 * `X-Device-Key` header — this is the endpoint a physical collar/ear-tag POSTs
 * to. No user JWT involved; devices are first-class principals.
 */
async function authDevice(req: import('express').Request) {
  const key = req.header('x-device-key')
  if (!key) throw unauthorized('Missing X-Device-Key header')
  const device = await prisma.device.findUnique({ where: { keyHash: hashToken(key) } })
  if (!device) throw unauthorized('Unknown device key')
  return device
}

const readingSchema = z.object({
  animalId: z.string().optional(), // defaults to the device's bound animal
  ts: z.string().datetime().optional(),
  temp: z.number().min(30).max(45),
  heart: z.number().int().min(20).max(200),
  resp: z.number().int().min(5).max(120),
  rumination: z.number().int().min(0).max(90),
  activity: z.number().int().min(0).max(100),
  humidity: z.number().int().min(0).max(100),
  ammonia: z.number().min(0).max(100),
  battery: z.number().int().min(0).max(100),
  signal: z.number().int().min(0).max(100),
})

// POST /ingest/telemetry — single reading from a device.
ingestRouter.post(
  '/telemetry',
  validate({ body: readingSchema }),
  asyncHandler(async (req, res) => {
    const device = await authDevice(req)
    const body = req.body as z.infer<typeof readingSchema>
    const animalId = body.animalId ?? device.animalId
    if (!animalId) throw badRequest('Device is not bound to an animal; provide animalId')

    const result = await ingestReading({
      deviceId: device.id,
      farmId: device.farmId,
      animalId,
      reading: {
        temp: body.temp,
        heart: body.heart,
        resp: body.resp,
        rumination: body.rumination,
        activity: body.activity,
        humidity: body.humidity,
        ammonia: body.ammonia,
        battery: body.battery,
        signal: body.signal,
      },
      at: body.ts ? new Date(body.ts) : undefined,
    })
    res.status(202).json({ accepted: true, ...result })
  }),
)

// POST /ingest/telemetry/batch — many readings at once (store-and-forward).
ingestRouter.post(
  '/telemetry/batch',
  validate({ body: z.object({ readings: z.array(readingSchema).min(1).max(500) }) }),
  asyncHandler(async (req, res) => {
    const device = await authDevice(req)
    const readings = (req.body as { readings: z.infer<typeof readingSchema>[] }).readings
    let accepted = 0
    for (const r of readings) {
      const animalId = r.animalId ?? device.animalId
      if (!animalId) continue
      await ingestReading({
        deviceId: device.id,
        farmId: device.farmId,
        animalId,
        reading: r,
        at: r.ts ? new Date(r.ts) : undefined,
      })
      accepted++
    }
    res.status(202).json({ accepted })
  }),
)
