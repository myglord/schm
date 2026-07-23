/** Typed HTTP errors — throw these anywhere; the error middleware formats them. */
export class HttpError extends Error {
  status: number
  code: string
  details?: unknown

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message)
    this.name = 'HttpError'
    this.status = status
    this.code = code
    this.details = details
  }
}

export const badRequest = (msg = 'Bad request', details?: unknown) =>
  new HttpError(400, 'bad_request', msg, details)
export const unauthorized = (msg = 'Not authenticated') =>
  new HttpError(401, 'unauthorized', msg)
export const forbidden = (msg = 'Not allowed') =>
  new HttpError(403, 'forbidden', msg)
export const notFound = (msg = 'Not found') =>
  new HttpError(404, 'not_found', msg)
export const conflict = (msg = 'Conflict') =>
  new HttpError(409, 'conflict', msg)
export const tooMany = (msg = 'Too many requests') =>
  new HttpError(429, 'rate_limited', msg)
