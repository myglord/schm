import type { Request, RequestHandler } from 'express'
import type { Role } from '@prisma/client'
import { verifyAccessToken, type AccessClaims } from '../../modules/auth/tokens.js'
import { forbidden, unauthorized } from '../errors.js'

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      auth?: AccessClaims
    }
  }
}

/** Require a valid access token; attaches `req.auth`. */
export const requireAuth: RequestHandler = (req, _res, next) => {
  const header = req.headers.authorization
  if (!header?.startsWith('Bearer ')) {
    return next(unauthorized('Missing bearer token'))
  }
  try {
    req.auth = verifyAccessToken(header.slice(7))
    next()
  } catch {
    next(unauthorized('Invalid or expired token'))
  }
}

/** Console surfaces each role may open — mirrors the frontend PERMISSIONS map. */
export const PERMISSIONS: Record<Role, string[]> = {
  super_admin: ['overview', 'animals', 'alerts', 'twin', 'ai', 'reports', 'billing', 'settings', 'admin'],
  farm_owner: ['overview', 'animals', 'alerts', 'twin', 'ai', 'reports', 'billing', 'settings'],
  veterinarian: ['overview', 'animals', 'alerts', 'twin', 'ai', 'reports', 'settings'],
  farm_staff: ['overview', 'animals', 'alerts', 'settings'],
  researcher: ['overview', 'animals', 'twin', 'ai', 'reports', 'settings'],
}

export const can = (role: Role, surface: string) => PERMISSIONS[role]?.includes(surface) ?? false

/** Restrict a route to specific roles. */
export const requireRole =
  (...roles: Role[]): RequestHandler =>
  (req, _res, next) => {
    if (!req.auth) return next(unauthorized())
    if (!roles.includes(req.auth.role)) {
      return next(forbidden(`Requires role: ${roles.join(' or ')}`))
    }
    next()
  }

/** Restrict a route to roles whose console permits `surface`. */
export const requireSurface =
  (surface: string): RequestHandler =>
  (req, _res, next) => {
    if (!req.auth) return next(unauthorized())
    if (!can(req.auth.role, surface)) {
      return next(forbidden(`Your role cannot access "${surface}"`))
    }
    next()
  }

/** The farm the request operates on — super_admin may target any via ?farmId. */
export function scopedFarmId(req: Request): string {
  if (!req.auth) throw unauthorized()
  if (req.auth.role === 'super_admin') {
    const override = (req.query.farmId as string) || (req.body?.farmId as string)
    return override || req.auth.farmId
  }
  return req.auth.farmId
}
