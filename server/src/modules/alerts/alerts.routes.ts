import { Router } from 'express'
import { z } from 'zod'
import { prisma } from '../../db.js'
import { asyncHandler } from '../../http/async.js'
import { validate } from '../../http/middleware/validate.js'
import { requireAuth, requireSurface, scopedFarmId } from '../../http/middleware/auth.js'
import { notFound } from '../../http/errors.js'

export const alertsRouter = Router()
alertsRouter.use(requireAuth, requireSurface('alerts'))

// GET /alerts — most recent alerts for the farm.
alertsRouter.get(
  '/',
  validate({
    query: z.object({
      unread: z.coerce.boolean().optional(),
      severity: z.enum(['critical', 'high', 'moderate', 'info']).optional(),
      take: z.coerce.number().int().min(1).max(200).default(60),
    }),
  }),
  asyncHandler(async (req, res) => {
    const farmId = scopedFarmId(req)
    const q = req.query as unknown as { unread?: boolean; severity?: string; take: number }
    const where = {
      farmId,
      ...(q.unread ? { read: false } : {}),
      ...(q.severity ? { severity: q.severity as never } : {}),
    }
    const [alerts, unreadCount] = await Promise.all([
      prisma.alert.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        take: Number(q.take),
        include: { animal: { select: { id: true, name: true } } },
      }),
      prisma.alert.count({ where: { farmId, read: false } }),
    ])
    res.json({ alerts, unreadCount })
  }),
)

// PATCH /alerts/:id/read — acknowledge one alert.
alertsRouter.patch(
  '/:id/read',
  validate({ params: z.object({ id: z.string() }) }),
  asyncHandler(async (req, res) => {
    const farmId = scopedFarmId(req)
    const existing = await prisma.alert.findFirst({ where: { id: req.params.id, farmId } })
    if (!existing) throw notFound('Alert not found')
    const alert = await prisma.alert.update({
      where: { id: existing.id },
      data: { read: true, ackById: req.auth!.sub, ackAt: new Date() },
    })
    res.json({ alert })
  }),
)

// POST /alerts/read-all — acknowledge every unread alert.
alertsRouter.post(
  '/read-all',
  asyncHandler(async (req, res) => {
    const farmId = scopedFarmId(req)
    const result = await prisma.alert.updateMany({
      where: { farmId, read: false },
      data: { read: true, ackById: req.auth!.sub, ackAt: new Date() },
    })
    res.json({ updated: result.count })
  }),
)
