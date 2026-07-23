import bcrypt from 'bcryptjs'
import type { User } from '@prisma/client'
import { prisma } from '../../db.js'
import { badRequest, conflict, unauthorized } from '../../http/errors.js'
import {
  generateRefreshToken,
  hashToken,
  signAccessToken,
  ttlToMs,
} from './tokens.js'
import { env } from '../../env.js'

export type PublicUser = {
  id: string
  name: string
  email: string
  role: User['role']
  farm: string
  farmId: string
  avatarUrl: string | null
}

export type AuthResult = {
  user: PublicUser
  accessToken: string
  refreshToken: string
}

function toPublic(user: User & { farm: { name: string } }): PublicUser {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    farm: user.farm.name,
    farmId: user.farmId,
    avatarUrl: user.avatarUrl,
  }
}

async function issueSession(
  user: User & { farm: { name: string } },
  ctx: { userAgent?: string; ip?: string },
): Promise<AuthResult> {
  const accessToken = signAccessToken({
    sub: user.id,
    role: user.role,
    farmId: user.farmId,
    email: user.email,
  })
  const { token, tokenHash } = generateRefreshToken()
  await prisma.refreshToken.create({
    data: {
      tokenHash,
      userId: user.id,
      expiresAt: new Date(Date.now() + ttlToMs(env.JWT_REFRESH_TTL)),
      userAgent: ctx.userAgent,
      ip: ctx.ip,
    },
  })
  await prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } })
  return { user: toPublic(user), accessToken, refreshToken: token }
}

export async function register(
  input: { name: string; email: string; password: string; farm: string },
  ctx: { userAgent?: string; ip?: string },
): Promise<AuthResult> {
  const existing = await prisma.user.findUnique({ where: { email: input.email } })
  if (existing) throw conflict('An account with that email already exists')

  const passwordHash = await bcrypt.hash(input.password, 10)

  // First user of a new farm becomes its owner; spins up a trial subscription.
  const user = await prisma.user.create({
    data: {
      name: input.name,
      email: input.email,
      passwordHash,
      role: 'farm_owner',
      farm: {
        create: {
          name: input.farm,
          subscription: {
            create: {
              plan: 'starter',
              cycle: 'monthly',
              status: 'trialing',
              seats: 2,
              currentPeriodEnd: new Date(Date.now() + 14 * 864e5),
            },
          },
        },
      },
    },
    include: { farm: true },
  })

  return issueSession(user, ctx)
}

export async function login(
  input: { email: string; password: string },
  ctx: { userAgent?: string; ip?: string },
): Promise<AuthResult> {
  const user = await prisma.user.findUnique({
    where: { email: input.email },
    include: { farm: true },
  })
  if (!user || !user.passwordHash) {
    throw unauthorized('That email and password don’t match')
  }
  const ok = await bcrypt.compare(input.password, user.passwordHash)
  if (!ok) throw unauthorized('That email and password don’t match')

  return issueSession(user, ctx)
}

/**
 * Google sign-in stub. A production build verifies the Google ID token with
 * google-auth-library; here we upsert a demo identity so the frontend's
 * `loginWithGoogle()` has a real endpoint to call.
 */
export async function loginWithGoogle(
  input: { email?: string; name?: string },
  ctx: { userAgent?: string; ip?: string },
): Promise<AuthResult> {
  const email = input.email ?? 'owner@schm.in'
  let user = await prisma.user.findUnique({ where: { email }, include: { farm: true } })

  if (!user) {
    user = await prisma.user.create({
      data: {
        name: input.name ?? 'Google User',
        email,
        provider: 'google',
        emailVerified: true,
        role: 'farm_owner',
        farm: {
          create: {
            name: 'My Farm',
            subscription: {
              create: { plan: 'starter', cycle: 'monthly', status: 'trialing', seats: 2 },
            },
          },
        },
      },
      include: { farm: true },
    })
  }

  return issueSession(user, ctx)
}

export async function refresh(
  refreshToken: string,
  ctx: { userAgent?: string; ip?: string },
): Promise<AuthResult> {
  const tokenHash = hashToken(refreshToken)
  const record = await prisma.refreshToken.findUnique({
    where: { tokenHash },
    include: { user: { include: { farm: true } } },
  })
  if (!record || record.revokedAt || record.expiresAt < new Date()) {
    throw unauthorized('Refresh token invalid or expired')
  }

  // Rotate: revoke the used token, issue a fresh pair.
  await prisma.refreshToken.update({
    where: { id: record.id },
    data: { revokedAt: new Date() },
  })
  return issueSession(record.user, ctx)
}

export async function logout(refreshToken: string): Promise<void> {
  const tokenHash = hashToken(refreshToken)
  await prisma.refreshToken
    .update({ where: { tokenHash }, data: { revokedAt: new Date() } })
    .catch(() => {
      /* already gone — logout is idempotent */
    })
}

export async function changePassword(
  userId: string,
  currentPassword: string,
  newPassword: string,
): Promise<void> {
  const user = await prisma.user.findUnique({ where: { id: userId } })
  if (!user) throw badRequest('User no longer exists')
  if (!user.passwordHash) {
    // OAuth-only account setting a password for the first time.
    await prisma.user.update({
      where: { id: userId },
      data: { passwordHash: await bcrypt.hash(newPassword, 10) },
    })
    return
  }
  const ok = await bcrypt.compare(currentPassword, user.passwordHash)
  if (!ok) throw unauthorized('Current password is incorrect')
  await prisma.user.update({
    where: { id: userId },
    data: { passwordHash: await bcrypt.hash(newPassword, 10) },
  })
  // Revoke all other sessions after a password change.
  await prisma.refreshToken.updateMany({
    where: { userId, revokedAt: null },
    data: { revokedAt: new Date() },
  })
}

export async function me(userId: string): Promise<PublicUser> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: { farm: true },
  })
  if (!user) throw badRequest('User no longer exists')
  return toPublic(user)
}
