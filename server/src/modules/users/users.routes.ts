import { Router } from 'express'
import { z } from 'zod'
import { prisma } from '../../db.js'
import { asyncHandler } from '../../http/async.js'
import { validate } from '../../http/middleware/validate.js'
import { requireAuth, requireRole, scopedFarmId } from '../../http/middleware/auth.js'
import { forbidden, notFound } from '../../http/errors.js'

export const usersRouter = Router()
usersRouter.use(requireAuth)

const publicSelect = {
  id: true,
  name: true,
  email: true,
  role: true,
  avatarUrl: true,
  provider: true,
  lastLoginAt: true,
  createdAt: true,
  farmId: true,
} as const

// Update the caller's own profile (name / avatar).
usersRouter.patch(
  '/me',
  validate({
    body: z.object({
      name: z.string().trim().min(1).max(80).optional(),
      avatarUrl: z.string().url().max(500).nullable().optional(),
    }),
  }),
  asyncHandler(async (req, res) => {
    const user = await prisma.user.update({
      where: { id: req.auth!.sub },
      data: req.body,
      select: publicSelect,
    })
    res.json({ user })
  }),
)

// List teammates in the caller's farm.
usersRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const farmId = scopedFarmId(req)
    const users = await prisma.user.findMany({
      where: { farmId },
      select: publicSelect,
      orderBy: { createdAt: 'asc' },
    })
    res.json({ users })
  }),
)

// Update a teammate's role — owners/admins only, within their farm.
usersRouter.patch(
  '/:id/role',
  requireRole('super_admin', 'farm_owner'),
  validate({
    params: z.object({ id: z.string() }),
    body: z.object({
      role: z.enum(['super_admin', 'farm_owner', 'veterinarian', 'farm_staff', 'researcher']),
    }),
  }),
  asyncHandler(async (req, res) => {
    const farmId = scopedFarmId(req)
    const target = await prisma.user.findUnique({ where: { id: req.params.id } })
    if (!target) throw notFound('User not found')
    if (req.auth!.role !== 'super_admin' && target.farmId !== farmId) {
      throw forbidden('Cannot modify a user outside your farm')
    }
    // Only super_admin may mint another super_admin.
    if (req.body.role === 'super_admin' && req.auth!.role !== 'super_admin') {
      throw forbidden('Only a super admin can grant super_admin')
    }
    const user = await prisma.user.update({
      where: { id: target.id },
      data: { role: req.body.role },
      select: publicSelect,
    })
    res.json({ user })
  }),
)
