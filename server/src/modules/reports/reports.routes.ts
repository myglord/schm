import { Router } from 'express'
import { z } from 'zod'
import { prisma } from '../../db.js'
import { asyncHandler } from '../../http/async.js'
import { validate } from '../../http/middleware/validate.js'
import { requireAuth, requireSurface, scopedFarmId } from '../../http/middleware/auth.js'
import { notFound } from '../../http/errors.js'

export const reportsRouter = Router()
reportsRouter.use(requireAuth, requireSurface('reports'))

// GET /reports — list generated reports.
reportsRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const farmId = scopedFarmId(req)
    const reports = await prisma.report.findMany({
      where: { farmId },
      orderBy: { createdAt: 'desc' },
      select: { id: true, kind: true, title: true, periodStart: true, periodEnd: true, createdAt: true },
    })
    res.json({ reports })
  }),
)

// GET /reports/:id — full report payload.
reportsRouter.get(
  '/:id',
  validate({ params: z.object({ id: z.string() }) }),
  asyncHandler(async (req, res) => {
    const farmId = scopedFarmId(req)
    const report = await prisma.report.findFirst({ where: { id: req.params.id, farmId } })
    if (!report) throw notFound('Report not found')
    res.json({ report })
  }),
)

/**
 * POST /reports/generate — compute a report from live herd data and persist it.
 * Supports weekly / monthly / health / disease / economic reports.
 */
reportsRouter.post(
  '/generate',
  validate({
    body: z.object({
      kind: z.enum(['weekly', 'monthly', 'health', 'disease', 'economic']),
      days: z.number().int().min(1).max(365).default(7),
    }),
  }),
  asyncHandler(async (req, res) => {
    const farmId = scopedFarmId(req)
    const { kind, days } = req.body as { kind: 'weekly' | 'monthly' | 'health' | 'disease' | 'economic'; days: number }
    const periodEnd = new Date()
    const periodStart = new Date(Date.now() - days * 864e5)

    const [animals, alerts, agg, criticalCount, highCount, moderateCount] = await Promise.all([
      prisma.animal.count({ where: { farmId, active: true } }),
      prisma.alert.count({ where: { farmId, createdAt: { gte: periodStart } } }),
      prisma.animal.aggregate({ where: { farmId, active: true }, _avg: { risk: true, lastTemp: true } }),
      prisma.animal.count({ where: { farmId, active: true, band: 'critical' } }),
      prisma.animal.count({ where: { farmId, active: true, band: 'high' } }),
      prisma.animal.count({ where: { farmId, active: true, band: 'moderate' } }),
    ])

    const avgRisk = Math.round(agg._avg.risk ?? 0)

    // Economic model: value protected by early detection (illustrative ₹).
    const valuePerAnimal = 45000 // ₹ per head
    // Critical animals carry the same avoided-loss weighting as high ones: both
    // are cases early isolation could have caught.
    const actionable = criticalCount + highCount
    const fmdMortalityAvoided = actionable * 0.15 // heads likely saved by early isolation
    const economicValue = Math.round(fmdMortalityAvoided * valuePerAnimal)

    const payload = {
      summary: {
        herdSize: animals,
        avgRisk,
        avgTemp: agg._avg.lastTemp ? +agg._avg.lastTemp.toFixed(2) : null,
        criticalRisk: criticalCount,
        highRisk: highCount,
        moderateRisk: moderateCount,
        alertsInPeriod: alerts,
      },
      disease:
        kind === 'disease' || kind === 'health'
          ? { fmdSuspected: actionable, isolationRecommended: criticalCount, vaccinationDue: Math.round(animals * 0.12) }
          : undefined,
      economic:
        kind === 'economic'
          ? {
              currency: 'INR',
              herdValue: animals * valuePerAnimal,
              estimatedLossAvoided: economicValue,
              subscriptionRoiMultiple: economicValue > 0 ? +(economicValue / (2399 * 12)).toFixed(1) : 0,
            }
          : undefined,
    }

    const titles: Record<string, string> = {
      weekly: `Weekly herd report (${days}d)`,
      monthly: `Monthly herd report (${days}d)`,
      health: 'Herd health report',
      disease: 'Disease surveillance report',
      economic: 'Economic impact report',
    }

    const report = await prisma.report.create({
      data: { farmId, kind, title: titles[kind], periodStart, periodEnd, payload },
    })
    res.status(201).json({ report })
  }),
)
