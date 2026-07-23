import type { ErrorRequestHandler, RequestHandler } from 'express'
import { ZodError } from 'zod'
import { Prisma } from '@prisma/client'
import { HttpError } from '../errors.js'
import { logger } from '../../logger.js'
import { isProd } from '../../env.js'

export const notFoundHandler: RequestHandler = (req, res) => {
  res.status(404).json({
    error: { code: 'not_found', message: `No route for ${req.method} ${req.path}` },
  })
}

export const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  // Zod validation errors -> 400 with field details
  if (err instanceof ZodError) {
    res.status(400).json({
      error: {
        code: 'validation_error',
        message: 'Request validation failed',
        details: err.flatten(),
      },
    })
    return
  }

  // Known Prisma errors -> friendly mapping
  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    if (err.code === 'P2002') {
      res.status(409).json({
        error: { code: 'conflict', message: 'A record with that value already exists' },
      })
      return
    }
    if (err.code === 'P2025') {
      res.status(404).json({ error: { code: 'not_found', message: 'Record not found' } })
      return
    }
  }

  if (err instanceof HttpError) {
    res.status(err.status).json({
      error: { code: err.code, message: err.message, ...(err.details ? { details: err.details } : {}) },
    })
    return
  }

  logger.error('Unhandled error', {
    message: (err as Error)?.message,
    stack: (err as Error)?.stack,
  })
  res.status(500).json({
    error: {
      code: 'internal_error',
      message: isProd ? 'Something went wrong' : (err as Error)?.message ?? 'Unknown error',
    },
  })
}
