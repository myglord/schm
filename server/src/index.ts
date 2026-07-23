import { createServer } from 'node:http'
import { createApp } from './app.js'
import { env } from './env.js'
import { prisma } from './db.js'
import { logger } from './logger.js'
import { attachWebSocket } from './realtime/ws.js'
import { startSimulator, stopSimulator } from './realtime/simulator.js'

async function main() {
  const app = createApp()
  const server = createServer(app)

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
