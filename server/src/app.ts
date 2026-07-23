// Vitals ids are BigInt (high-volume table) — teach JSON to serialize them.
;(BigInt.prototype as unknown as { toJSON: () => string }).toJSON = function () {
  return this.toString()
}

import express from 'express'
import cors from 'cors'
import helmet from 'helmet'
import compression from 'compression'
import morgan from 'morgan'
import { env, isProd } from './env.js'
import { prisma } from './db.js'
import { apiRouter } from './router.js'
import { errorHandler, notFoundHandler } from './http/middleware/error.js'
import { asyncHandler } from './http/async.js'

export function createApp() {
  const app = express()

  app.set('trust proxy', 1)
  app.use(helmet())
  app.use(
    cors({
      origin: (origin, cb) => {
        // allow same-origin / curl (no origin) and configured web origins
        if (!origin || env.CORS_ORIGINS.includes(origin)) return cb(null, true)
        cb(new Error(`Origin ${origin} not allowed by CORS`))
      },
      credentials: true,
    }),
  )
  app.use(compression())
  app.use(express.json({ limit: '1mb' }))
  app.use(express.urlencoded({ extended: true }))
  if (!isProd) app.use(morgan('dev'))

  // Liveness + readiness
  app.get('/health', (_req, res) => {
    res.json({ status: 'ok', service: 'schm-server', ts: new Date().toISOString() })
  })
  app.get(
    '/ready',
    asyncHandler(async (_req, res) => {
      await prisma.$queryRaw`SELECT 1`
      res.json({ status: 'ready', db: 'up' })
    }),
  )

  app.use('/api/v1', apiRouter)

  app.use(notFoundHandler)
  app.use(errorHandler)

  return app
}
