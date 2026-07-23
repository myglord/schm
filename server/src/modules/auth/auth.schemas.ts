import { z } from 'zod'

export const registerSchema = z.object({
  name: z.string().trim().min(2).max(80),
  email: z.string().trim().toLowerCase().email(),
  password: z.string().min(6).max(200),
  farm: z.string().trim().min(2).max(120).default('My Farm'),
})

export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email(),
  password: z.string().min(1),
})

export const refreshSchema = z.object({
  refreshToken: z.string().min(10),
})

export const googleSchema = z.object({
  // demo/stub: accept a mock identity; a real impl verifies a Google ID token
  email: z.string().trim().toLowerCase().email().optional(),
  name: z.string().trim().min(2).optional(),
  idToken: z.string().optional(),
})

export type RegisterInput = z.infer<typeof registerSchema>
export type LoginInput = z.infer<typeof loginSchema>
