import { Router } from 'express'
import { prisma } from '../../db.js'
import { asyncHandler } from '../../http/async.js'
import { requireAuth, requireRole } from '../../http/middleware/auth.js'
import { modelInfo } from '../ai/model.js'

export const adminRouter = Router()
// Platform administration — super_admin only.
adminRouter.use(requireAuth, requireRole('super_admin'))

// GET /admin/farms — every farm with headline counts.
adminRouter.get(
  '/farms',
  asyncHandler(async (_req, res) => {
    const farms = await prisma.farm.findMany({
      orderBy: { createdAt: 'asc' },
      include: {
        _count: { select: { users: true, animals: true, devices: true, alerts: true } },
        subscription: { select: { plan: true, status: true, cycle: true } },
      },
    })
    res.json({ farms })
  }),
)

// GET /admin/stats — platform-wide rollup.
adminRouter.get(
  '/stats',
  asyncHandler(async (_req, res) => {
    const [farms, users, animals, devices, highRisk, openAlerts, activeSubs, paidInvoices] =
      await Promise.all([
        prisma.farm.count(),
        prisma.user.count(),
        prisma.animal.count(),
        prisma.device.count(),
        prisma.animal.count({ where: { band: 'high' } }),
        prisma.alert.count({ where: { read: false } }),
        prisma.subscription.count({ where: { status: 'active' } }),
        prisma.invoice.aggregate({ where: { status: 'paid' }, _sum: { amount: true } }),
      ])
    res.json({
      farms,
      users,
      animals,
      devices,
      highRisk,
      openAlerts,
      activeSubscriptions: activeSubs,
      revenuePaise: paidInvoices._sum.amount ?? 0,
      model: modelInfo(),
    })
  }),
)
