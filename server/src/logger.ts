import { isProd } from './env.js'

type Level = 'debug' | 'info' | 'warn' | 'error'

const COLORS: Record<Level, string> = {
  debug: '\x1b[90m',
  info: '\x1b[36m',
  warn: '\x1b[33m',
  error: '\x1b[31m',
}
const RESET = '\x1b[0m'

function emit(level: Level, msg: string, meta?: unknown) {
  const ts = new Date().toISOString()
  if (isProd) {
    // structured JSON line for aggregators
    process.stdout.write(
      JSON.stringify({ ts, level, msg, ...(meta ? { meta } : {}) }) + '\n',
    )
    return
  }
  const tag = `${COLORS[level]}${level.toUpperCase().padEnd(5)}${RESET}`
  // eslint-disable-next-line no-console
  console.log(`${tag} \x1b[90m${ts}${RESET} ${msg}`, meta ?? '')
}

export const logger = {
  debug: (msg: string, meta?: unknown) => emit('debug', msg, meta),
  info: (msg: string, meta?: unknown) => emit('info', msg, meta),
  warn: (msg: string, meta?: unknown) => emit('warn', msg, meta),
  error: (msg: string, meta?: unknown) => emit('error', msg, meta),
}
