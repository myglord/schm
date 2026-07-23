import 'dotenv/config'
import { z } from 'zod'

/**
 * Central, validated environment. Import `env` anywhere instead of touching
 * `process.env` directly — a bad/missing value fails fast at boot.
 */
const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),

  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),

  JWT_ACCESS_SECRET: z.string().min(8),
  JWT_REFRESH_SECRET: z.string().min(8),
  JWT_ACCESS_TTL: z.string().default('15m'),
  JWT_REFRESH_TTL: z.string().default('30d'),

  CORS_ORIGINS: z
    .string()
    .default('http://localhost:5173')
    .transform((s) => s.split(',').map((o) => o.trim()).filter(Boolean)),

  SIMULATOR_ENABLED: z
    .string()
    .default('true')
    .transform((s) => s === 'true' || s === '1'),
  SIMULATOR_INTERVAL_MS: z.coerce.number().int().positive().default(1000),

  BILLING_CURRENCY: z.string().default('INR'),
})

const parsed = schema.safeParse(process.env)
if (!parsed.success) {
  // eslint-disable-next-line no-console
  console.error('✖ Invalid environment configuration:')
  console.error(parsed.error.flatten().fieldErrors)
  process.exit(1)
}

export const env = parsed.data
export const isProd = env.NODE_ENV === 'production'
