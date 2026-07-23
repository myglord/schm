import { Router } from 'express'
import { z } from 'zod'
import { prisma } from '../../db.js'
import { asyncHandler } from '../../http/async.js'
import { validate } from '../../http/middleware/validate.js'
import { requireAuth, requireRole, scopedFarmId } from '../../http/middleware/auth.js'
import { notFound } from '../../http/errors.js'

export const farmsRouter = Router()
farmsRouter.use(requireAuth)

// GET /farms/current — the caller's farm with headline counts.
farmsRouter.get(
  '/current',
  asyncHandler(async (req, res) => {
    const farmId = scopedFarmId(req)
    const farm = await prisma.farm.findUnique({
      where: { id: farmId },
      include: { _count: { select: { users: true, animals: true, devices: true } } },
    })
    if (!farm) throw notFound('Farm not found')
    res.json({ farm })
  }),
)

// PATCH /farms/current — rename / relocate the farm (owners & admins only).
farmsRouter.patch(
  '/current',
  requireRole('super_admin', 'farm_owner'),
  validate({
    body: z.object({
      name: z.string().trim().min(1).max(120).optional(),
      location: z.string().trim().max(200).nullable().optional(),
      timezone: z.string().trim().max(64).optional(),
    }),
  }),
  asyncHandler(async (req, res) => {
    const farmId = scopedFarmId(req)
    const farm = await prisma.farm.update({ where: { id: farmId }, data: req.body })
    res.json({ farm })
  }),
)
