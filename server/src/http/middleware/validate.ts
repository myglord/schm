import type { RequestHandler } from 'express'
import type { ZodTypeAny, z } from 'zod'

type Schemas = {
  body?: ZodTypeAny
  query?: ZodTypeAny
  params?: ZodTypeAny
}

/**
 * Validate + coerce request parts against Zod schemas. Parsed values replace
 * the originals so downstream handlers get typed, trimmed data.
 */
export const validate =
  (schemas: Schemas): RequestHandler =>
  (req, _res, next) => {
    try {
      if (schemas.body) req.body = schemas.body.parse(req.body)
      if (schemas.query) Object.assign(req.query, schemas.query.parse(req.query))
      if (schemas.params) Object.assign(req.params, schemas.params.parse(req.params))
      next()
    } catch (err) {
      next(err)
    }
  }

export type Infer<T extends ZodTypeAny> = z.infer<T>
