import { Router } from 'express'
import { z } from 'zod'
import rateLimit from 'express-rate-limit'
import { asyncHandler } from '../../http/async.js'
import { validate } from '../../http/middleware/validate.js'
import { requireAuth } from '../../http/middleware/auth.js'
import { badRequest } from '../../http/errors.js'
import * as service from './auth.service.js'
import {
  googleSchema,
  loginSchema,
  refreshSchema,
  registerSchema,
} from './auth.schemas.js'

export const authRouter = Router()

// Throttle credential endpoints against brute force.
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: { code: 'rate_limited', message: 'Too many attempts, try again later' } },
})

const ctxOf = (req: import('express').Request) => ({
  userAgent: req.headers['user-agent'],
  ip: req.ip,
})

authRouter.post(
  '/register',
  authLimiter,
  validate({ body: registerSchema }),
  asyncHandler(async (req, res) => {
    const result = await service.register(req.body, ctxOf(req))
    res.status(201).json(result)
  }),
)

authRouter.post(
  '/login',
  authLimiter,
  validate({ body: loginSchema }),
  asyncHandler(async (req, res) => {
    const result = await service.login(req.body, ctxOf(req))
    res.json(result)
  }),
)

authRouter.post(
  '/google',
  authLimiter,
  validate({ body: googleSchema }),
  asyncHandler(async (req, res) => {
    const result = await service.loginWithGoogle(req.body, ctxOf(req))
    res.json(result)
  }),
)

authRouter.post(
  '/refresh',
  validate({ body: refreshSchema }),
  asyncHandler(async (req, res) => {
    const result = await service.refresh(req.body.refreshToken, ctxOf(req))
    res.json(result)
  }),
)

authRouter.post(
  '/logout',
  asyncHandler(async (req, res) => {
    const token = req.body?.refreshToken
    if (!token) throw badRequest('refreshToken is required')
    await service.logout(token)
    res.status(204).end()
  }),
)

authRouter.get(
  '/me',
  requireAuth,
  asyncHandler(async (req, res) => {
    const user = await service.me(req.auth!.sub)
    res.json({ user })
  }),
)

authRouter.post(
  '/change-password',
  requireAuth,
  validate({
    body: z.object({
      currentPassword: z.string().default(''),
      newPassword: z.string().min(6, 'New password must be at least 6 characters'),
    }),
  }),
  asyncHandler(async (req, res) => {
    await service.changePassword(req.auth!.sub, req.body.currentPassword, req.body.newPassword)
    res.status(204).end()
  }),
)
