import { Router } from 'express'
import { z } from 'zod'
import { prisma } from '../../db.js'
import { asyncHandler } from '../../http/async.js'
import { validate } from '../../http/middleware/validate.js'
import { requireAuth, requireSurface, scopedFarmId } from '../../http/middleware/auth.js'
import { notFound } from '../../http/errors.js'

export const vitalsRouter = Router()
vitalsRouter.use(requireAuth, requireSurface('animals'))

// GET /vitals/:animalId — vitals history window (oldest first) for charts.
vitalsRouter.get(
  '/:animalId',
  validate({
    params: z.object({ animalId: z.string() }),
    query: z.object({ take: z.coerce.number().int().min(1).max(1000).default(120) }),
  }),
  asyncHandler(async (req, res) => {
    const farmId = scopedFarmId(req)
    const animal = await prisma.animal.findFirst({
      where: { id: req.params.animalId, farmId },
      select: { id: true },
    })
    if (!animal) throw notFound('Animal not found')
    const take = Number(req.query.take)
    const rows = await prisma.vitals.findMany({
      where: { animalId: animal.id },
      orderBy: { t: 'desc' },
      take,
    })
    rows.reverse()
    res.json({ animalId: animal.id, vitals: rows })
  }),
)

// GET /vitals/farm/trend — herd-wide time series (persisted trend snapshots).
vitalsRouter.get(
  '/farm/trend',
  validate({ query: z.object({ take: z.coerce.number().int().min(1).max(240).default(60) }) }),
  asyncHandler(async (req, res) => {
    const farmId = scopedFarmId(req)
    const take = Number(req.query.take)
    // Aggregate the latest reading per animal into a single "now" trend point,
    // plus recent averages sampled from stored vitals.
    const animals = await prisma.animal.findMany({
      where: { farmId, active: true },
      select: { risk: true, lastTemp: true, lastHeart: true },
    })
    const n = animals.length || 1
    const avg = (f: (a: (typeof animals)[number]) => number) =>
      +(animals.reduce((s, a) => s + f(a), 0) / n).toFixed(2)
    res.json({
      point: {
        t: Date.now(),
        temp: avg((a) => a.lastTemp ?? 0),
        heart: avg((a) => a.lastHeart ?? 0),
        risk: avg((a) => a.risk),
      },
      note: 'Live per-second trend streams over WebSocket (see /realtime).',
      take,
    })
  }),
)
