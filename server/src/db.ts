import { PrismaClient } from '@prisma/client'
import { isProd } from './env.js'

/**
 * Single shared Prisma client. Guarded against multiple instances during
 * dev hot-reload (tsx watch re-imports the module).
 */
const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient }

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    log: isProd ? ['error', 'warn'] : ['error', 'warn'],
  })

if (!isProd) globalForPrisma.prisma = prisma
