import { createServer } from 'node:http'
import { createApp } from './app.js'
import { env } from './env.js'
import { prisma } from './db.js'
import { logger } from './logger.js'
import { attachWebSocket } from './realtime/ws.js'
import { startSimulator, stopSimulator } from './realtime/simulator.js'
import { schmfInfo } from './modules/ai/schmf.js'
import { BAND_THRESHOLDS } from './domain/telemetry.js'

async function main() {
  const app = createApp()
  const server = createServer(app)

  // Load the Intelligence Layer up front rather than on the first reading.
  // Besides avoiding a slow first request, this is what applies the calibrated
  // decision-layer thresholds — until the model is loaded, `riskBand` would
  // band against the compiled-in defaults and the first few animals scored
  // after a restart would be judged on a different scale from the rest.
  const schmf = schmfInfo()
  if (schmf.trained) {
    logger.info(`SCHMF Intelligence Layer loaded: ${schmf.version}`, {
      bands: BAND_THRESHOLDS,
    })
  } else {
    logger.warn('No trained SCHMF model — falling back to the clinical risk index. Run `npm run train`.')
  }

  attachWebSocket(server)

  server.listen(env.PORT, () => {
    logger.info(`SCHM API listening on http://localhost:${env.PORT}`)
    logger.info(`Environment: ${env.NODE_ENV}`)
    startSimulator()
  })

  const shutdown = async (signal: string) => {
    logger.warn(`${signal} received — shutting down`)
    stopSimulator()
    server.close()
    await prisma.$disconnect()
    process.exit(0)
  }
  process.on('SIGINT', () => void shutdown('SIGINT'))
  process.on('SIGTERM', () => void shutdown('SIGTERM'))
}

main().catch((err) => {
  logger.error('Fatal boot error', { message: (err as Error).message })
  process.exit(1)
})
