import { Router } from 'express'
import crypto from 'node:crypto'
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
import { PLANS, amountPaise } from './plans.js'

export const billingRouter = Router()

// Public: plan catalogue (no auth needed, powers the pricing page).
billingRouter.get('/plans', (_req, res) => {
  res.json({ plans: PLANS, currency: 'INR' })
})

billingRouter.use(requireAuth, requireSurface('billing'))

// GET /billing/subscription — current subscription for the farm.
billingRouter.get(
  '/subscription',
  asyncHandler(async (req, res) => {
    const farmId = scopedFarmId(req)
    const subscription = await prisma.subscription.findUnique({ where: { farmId } })
    res.json({ subscription })
  }),
)

// GET /billing/invoices — invoice history.
billingRouter.get(
  '/invoices',
  asyncHandler(async (req, res) => {
    const farmId = scopedFarmId(req)
    const invoices = await prisma.invoice.findMany({
      where: { farmId },
      orderBy: { issuedAt: 'desc' },
    })
    res.json({ invoices })
  }),
)

/**
 * POST /billing/checkout — create a mock Razorpay-style order for a plan change.
 * A real integration returns an order id from the gateway; the client opens the
 * gateway widget and the webhook confirms payment. Here we mint an order the
 * client would hand to the (mock) gateway.
 */
billingRouter.post(
  '/checkout',
  requireRole('super_admin', 'farm_owner'),
  validate({
    body: z.object({
      plan: z.enum(['starter', 'professional', 'enterprise']),
      cycle: z.enum(['monthly', 'yearly']).default('monthly'),
    }),
  }),
  asyncHandler(async (req, res) => {
    const { plan, cycle } = req.body as { plan: 'starter' | 'professional' | 'enterprise'; cycle: 'monthly' | 'yearly' }
    const amount = amountPaise(plan, cycle)
    const order = {
      id: `order_${crypto.randomBytes(10).toString('hex')}`,
      amount,
      currency: 'INR',
      plan,
      cycle,
      // A real gateway key id would go here for the client widget.
      gateway: 'razorpay-mock',
      status: 'created',
    }
    res.status(201).json({ order })
  }),
)

/**
 * POST /billing/confirm — simulate the gateway webhook confirming payment.
 * Activates the subscription and writes a paid invoice.
 */
billingRouter.post(
  '/confirm',
  requireRole('super_admin', 'farm_owner'),
  validate({
    body: z.object({
      plan: z.enum(['starter', 'professional', 'enterprise']),
      cycle: z.enum(['monthly', 'yearly']).default('monthly'),
      orderId: z.string(),
    }),
  }),
  asyncHandler(async (req, res) => {
    const farmId = scopedFarmId(req)
    const { plan, cycle, orderId } = req.body as {
      plan: 'starter' | 'professional' | 'enterprise'
      cycle: 'monthly' | 'yearly'
      orderId: string
    }
    const amount = amountPaise(plan, cycle)
    const periodMs = cycle === 'yearly' ? 365 * 864e5 : 30 * 864e5

    const subscription = await prisma.subscription.upsert({
      where: { farmId },
      update: {
        plan,
        cycle,
        status: 'active',
        currentPeriodEnd: new Date(Date.now() + periodMs),
      },
      create: {
        farmId,
        plan,
        cycle,
        status: 'active',
        seats: plan === 'starter' ? 2 : plan === 'professional' ? 8 : 50,
        currentPeriodEnd: new Date(Date.now() + periodMs),
      },
    })

    const count = await prisma.invoice.count({ where: { farmId } })
    const invoice = await prisma.invoice.create({
      data: {
        farmId,
        number: `SCHM-${new Date().getFullYear()}-${String(count + 1).padStart(4, '0')}`,
        plan,
        cycle,
        amount,
        currency: 'INR',
        status: 'paid',
        gatewayRef: orderId,
        paidAt: new Date(),
      },
    })

    res.json({ subscription, invoice })
  }),
)
