import { prisma } from '../db.js'
import { env } from '../env.js'
import { logger } from '../logger.js'
import { sampleVitals, clamp } from '../domain/telemetry.js'
import { ingestReading } from '../modules/ingest/ingest.service.js'
import { hub } from './hub.js'

/**
 * Built-in farm simulator. Advances each animal's hidden `stress` as a random
 * walk (sick animals keep drifting up), samples fresh vitals, and pushes them
 * through the SAME ingest pipeline a real device would use. This keeps the demo
 * alive without external hardware; disable with SIMULATOR_ENABLED=false and let
 * the standalone device simulator (scripts/device-simulator.ts) drive instead.
 */
let timer: ReturnType<typeof setInterval> | null = null

export function startSimulator() {
  if (!env.SIMULATOR_ENABLED) {
    logger.info('Built-in simulator disabled (SIMULATOR_ENABLED=false)')
    return
  }
  if (timer) return

  logger.info(`Built-in simulator running every ${env.SIMULATOR_INTERVAL_MS}ms`)
  timer = setInterval(() => {
    void tick().catch((e) => logger.error('Simulator tick failed', { message: (e as Error).message }))
  }, env.SIMULATOR_INTERVAL_MS)
}

export function stopSimulator() {
  if (timer) clearInterval(timer)
  timer = null
}

async function tick() {
  const animals = await prisma.animal.findMany({
    where: { active: true },
    select: { id: true, farmId: true, stress: true, device: { select: { id: true } } },
  })
  if (!animals.length) return

  // Advance the whole herd, then emit a per-farm trend point.
  const farmAgg = new Map<string, { risk: number; temp: number; heart: number; n: number }>()

  for (let i = 0; i < animals.length; i++) {
    const a = animals[i]
    const drift = a.stress > 0.55 ? 0.004 : 0
    const stress = clamp(a.stress + (Math.random() - 0.5) * 0.02 + drift, 0.02, 0.98)
    const v = sampleVitals(Date.now() + i * 97, stress)

    await prisma.animal.update({ where: { id: a.id }, data: { stress } })

    const deviceId = a.device?.id ?? `SIM-${a.id}`
    const { risk } = await ingestReading({
      deviceId,
      farmId: a.farmId,
      animalId: a.id,
      reading: {
        temp: v.temp,
        heart: v.heart,
        resp: v.resp,
        rumination: v.rumination,
        activity: v.activity,
        humidity: v.humidity,
        ammonia: v.ammonia,
        battery: v.battery,
        signal: v.signal,
      },
    })

    const agg = farmAgg.get(a.farmId) ?? { risk: 0, temp: 0, heart: 0, n: 0 }
    agg.risk += risk
    agg.temp += v.temp
    agg.heart += v.heart
    agg.n += 1
    farmAgg.set(a.farmId, agg)
  }

  for (const [farmId, agg] of farmAgg) {
    hub.publish(farmId, {
      type: 'trend',
      farmId,
      point: {
        t: Date.now(),
        risk: +(agg.risk / agg.n).toFixed(2),
        temp: +(agg.temp / agg.n).toFixed(2),
        heart: +(agg.heart / agg.n).toFixed(2),
      },
    })
  }
}
