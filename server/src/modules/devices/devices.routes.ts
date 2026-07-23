import { Router } from 'express'
import { z } from 'zod'
import { prisma } from '../../db.js'
import { asyncHandler } from '../../http/async.js'
import { validate } from '../../http/middleware/validate.js'
import {
  requireAuth,
  requireRole,
  requireSurface,
  scopedFarmId,
} from '../../http/middleware/auth.js'
import { notFound } from '../../http/errors.js'
import { provisionDevice, rotateDeviceKey } from './devices.service.js'

export const devicesRouter = Router()
devicesRouter.use(requireAuth, requireSurface('settings'))

const publicSelect = {
  id: true,
  farmId: true,
  animalId: true,
  type: true,
  status: true,
  firmware: true,
  battery: true,
  signal: true,
  lastSeenAt: true,
  createdAt: true,
} as const

// GET /devices — fleet for the farm (never exposes key hashes).
devicesRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const farmId = scopedFarmId(req)
    const devices = await prisma.device.findMany({
      where: { farmId },
      select: { ...publicSelect, animal: { select: { id: true, name: true } } },
      orderBy: { id: 'asc' },
    })
    const online = devices.filter(
      (d) => d.lastSeenAt && Date.now() - new Date(d.lastSeenAt).getTime() < 15_000,
    ).length
    res.json({ devices, total: devices.length, online })
  }),
)

// POST /devices — provision a new device; returns the plaintext key once.
devicesRouter.post(
  '/',
  requireRole('super_admin', 'farm_owner'),
  validate({
    body: z.object({
      animalId: z.string().optional(),
      type: z.enum(['collar', 'ear_tag', 'bolus']).optional(),
      id: z.string().optional(),
    }),
  }),
  asyncHandler(async (req, res) => {
    const farmId = scopedFarmId(req)
    const { device, key } = await provisionDevice({ farmId, ...req.body })
    res.status(201).json({
      device: { ...device, keyHash: undefined },
      key,
      warning: 'Store this key now — it will not be shown again.',
    })
  }),
)

// POST /devices/:id/rotate-key — issue a fresh key.
devicesRouter.post(
  '/:id/rotate-key',
  requireRole('super_admin', 'farm_owner'),
  validate({ params: z.object({ id: z.string() }) }),
  asyncHandler(async (req, res) => {
    const farmId = scopedFarmId(req)
    const existing = await prisma.device.findFirst({ where: { id: req.params.id, farmId } })
    if (!existing) throw notFound('Device not found')
    const { device, key } = await rotateDeviceKey(existing.id)
    res.json({ device: { ...device, keyHash: undefined }, key })
  }),
)
