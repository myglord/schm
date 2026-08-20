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

export const animalsRouter = Router()
animalsRouter.use(requireAuth, requireSurface('animals'))

const listQuery = z.object({
  band: z.enum(['normal', 'moderate', 'high', 'critical']).optional(),
  barn: z.enum(['Barn A', 'Barn B', 'Pasture']).optional(),
  search: z.string().trim().optional(),
  take: z.coerce.number().int().min(1).max(500).default(200),
  skip: z.coerce.number().int().min(0).default(0),
})

// Barn enum maps to Prisma's identifier form (spaces -> underscores).
const barnToDb = (b?: string) =>
  b === 'Barn A' ? 'Barn_A' : b === 'Barn B' ? 'Barn_B' : b === 'Pasture' ? 'Pasture' : undefined

// GET /animals — herd roster with denormalised latest reading.
animalsRouter.get(
  '/',
  validate({ query: listQuery }),
  asyncHandler(async (req, res) => {
    const farmId = scopedFarmId(req)
    const q = req.query as unknown as z.infer<typeof listQuery>
    const where = {
      farmId,
      active: true,
      ...(q.band ? { band: q.band } : {}),
      ...(q.barn ? { barn: barnToDb(q.barn) as never } : {}),
      ...(q.search
        ? {
            OR: [
              { name: { contains: q.search, mode: 'insensitive' as const } },
              { id: { contains: q.search, mode: 'insensitive' as const } },
            ],
          }
        : {}),
    }
    const [animals, total] = await Promise.all([
      prisma.animal.findMany({
        where,
        orderBy: [{ risk: 'desc' }, { name: 'asc' }],
        take: q.take,
        skip: q.skip,
      }),
      prisma.animal.count({ where }),
    ])
    res.json({ animals, total, take: q.take, skip: q.skip })
  }),
)

// GET /animals/summary — herd KPIs for the overview page.
animalsRouter.get(
  '/summary',
  asyncHandler(async (req, res) => {
    const farmId = scopedFarmId(req)
    const [total, critical, high, moderate, normal, agg] = await Promise.all([
      prisma.animal.count({ where: { farmId, active: true } }),
      prisma.animal.count({ where: { farmId, active: true, band: 'critical' } }),
      prisma.animal.count({ where: { farmId, active: true, band: 'high' } }),
      prisma.animal.count({ where: { farmId, active: true, band: 'moderate' } }),
      prisma.animal.count({ where: { farmId, active: true, band: 'normal' } }),
      prisma.animal.aggregate({
        where: { farmId, active: true },
        _avg: { risk: true, lastTemp: true, lastHeart: true },
      }),
    ])
    res.json({
      total,
      bands: { normal, moderate, high, critical },
      avgRisk: Math.round(agg._avg.risk ?? 0),
      avgTemp: agg._avg.lastTemp ? +agg._avg.lastTemp.toFixed(2) : null,
      avgHeart: agg._avg.lastHeart ? Math.round(agg._avg.lastHeart) : null,
    })
  }),
)

// GET /animals/:id — full detail incl. recent vitals + case notes.
animalsRouter.get(
  '/:id',
  validate({ params: z.object({ id: z.string() }) }),
  asyncHandler(async (req, res) => {
    const farmId = scopedFarmId(req)
    const animal = await prisma.animal.findFirst({
      where: { id: req.params.id, farmId },
      include: {
        vitals: { orderBy: { t: 'desc' }, take: 120 },
        caseNotes: {
          orderBy: { createdAt: 'desc' },
          include: { author: { select: { id: true, name: true, role: true } } },
        },
      },
    })
    if (!animal) throw notFound('Animal not found')
    // return vitals oldest-first for charting
    animal.vitals.reverse()
    res.json({ animal })
  }),
)

// POST /animals — register a new animal (owner/staff/admin).
const createSchema = z.object({
  id: z.string().trim().min(2).max(20).optional(),
  name: z.string().trim().min(1).max(60),
  breed: z.string().trim().min(1).max(80),
  ageMonths: z.number().int().min(0).max(400),
  barn: z.enum(['Barn A', 'Barn B', 'Pasture']),
  vaccinated: z.string().datetime().optional(),
})
animalsRouter.post(
  '/',
  requireRole('super_admin', 'farm_owner', 'farm_staff'),
  validate({ body: createSchema }),
  asyncHandler(async (req, res) => {
    const farmId = scopedFarmId(req)
    const body = req.body as z.infer<typeof createSchema>
    const count = await prisma.animal.count({ where: { farmId } })
    const id = body.id ?? `A-${2200 + count}`
    const animal = await prisma.animal.create({
      data: {
        id,
        farmId,
        name: body.name,
        breed: body.breed,
        ageMonths: body.ageMonths,
        barn: barnToDb(body.barn) as never,
        vaccinated: body.vaccinated ? new Date(body.vaccinated) : null,
        stress: 0.08,
      },
    })
    res.status(201).json({ animal })
  }),
)

// PATCH /animals/:id — edit metadata.
const patchSchema = z.object({
  name: z.string().trim().min(1).max(60).optional(),
  breed: z.string().trim().min(1).max(80).optional(),
  ageMonths: z.number().int().min(0).max(400).optional(),
  barn: z.enum(['Barn A', 'Barn B', 'Pasture']).optional(),
  vaccinated: z.string().datetime().nullable().optional(),
  active: z.boolean().optional(),
})
animalsRouter.patch(
  '/:id',
  requireRole('super_admin', 'farm_owner', 'farm_staff', 'veterinarian'),
  validate({ params: z.object({ id: z.string() }), body: patchSchema }),
  asyncHandler(async (req, res) => {
    const farmId = scopedFarmId(req)
    const body = req.body as z.infer<typeof patchSchema>
    const existing = await prisma.animal.findFirst({ where: { id: req.params.id, farmId } })
    if (!existing) throw notFound('Animal not found')
    const animal = await prisma.animal.update({
      where: { id: existing.id },
      data: {
        ...(body.name !== undefined ? { name: body.name } : {}),
        ...(body.breed !== undefined ? { breed: body.breed } : {}),
        ...(body.ageMonths !== undefined ? { ageMonths: body.ageMonths } : {}),
        ...(body.barn !== undefined ? { barn: barnToDb(body.barn) as never } : {}),
        ...(body.vaccinated !== undefined
          ? { vaccinated: body.vaccinated ? new Date(body.vaccinated) : null }
          : {}),
        ...(body.active !== undefined ? { active: body.active } : {}),
      },
    })
    res.json({ animal })
  }),
)

// POST /animals/:id/notes — vet/owner case note.
animalsRouter.post(
  '/:id/notes',
  requireRole('super_admin', 'farm_owner', 'veterinarian'),
  validate({
    params: z.object({ id: z.string() }),
    body: z.object({ body: z.string().trim().min(1).max(4000) }),
  }),
  asyncHandler(async (req, res) => {
    const farmId = scopedFarmId(req)
    const animal = await prisma.animal.findFirst({ where: { id: req.params.id, farmId } })
    if (!animal) throw notFound('Animal not found')
    const note = await prisma.caseNote.create({
      data: { animalId: animal.id, authorId: req.auth!.sub, body: req.body.body },
      include: { author: { select: { id: true, name: true, role: true } } },
    })
    res.status(201).json({ note })
  }),
)
