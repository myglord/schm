/**
 * Built-in farm simulator — the demo's source of live telemetry.
 *
 * Each tick advances one *monitoring epoch* for the whole herd: the hidden
 * disease state moves, the weather moves, a full multi-sensor sample is drawn,
 * and it is pushed through the SAME ingestion pipeline a physical collar uses.
 * Nothing here bypasses preprocessing, the models or the decision layer.
 *
 * ── Compressed time ───────────────────────────────────────────────────────
 * One epoch represents one simulated HOUR but fires every second, so a 14-day
 * disease course plays out in about six minutes and the console is worth
 * watching. The models are indifferent to this: they count epochs, never
 * wall-clock seconds, and were trained on the same epoch clock.
 *
 * Disable with SIMULATOR_ENABLED=false and drive the herd from the standalone
 * collar fleet in `scripts/device-simulator.ts` instead.
 */
import { prisma } from '../db.js'
import { env } from '../env.js'
import { logger } from '../logger.js'
import { clamp, sampleVitals } from '../domain/telemetry.js'
import { severityAt, weatherAt, type Infection } from '../domain/fmd.js'
import { ingestReading } from '../modules/ingest/ingest.service.js'
import { hub } from './hub.js'

let timer: ReturnType<typeof setInterval> | null = null
let epoch = 0

/**
 * Infection plans, held in memory and keyed by animal.
 *
 * The `stress` column on `animals` is the persisted, restart-surviving state;
 * this map is the richer trajectory (infection time, incubation, steepness)
 * that produces it. An animal whose stress is already high when the server
 * boots is adopted into a mid-course infection so the demo does not reset the
 * outbreak on every restart.
 */
const infections = new Map<string, Infection | null>()

export function startSimulator() {
  if (!env.SIMULATOR_ENABLED) {
    logger.info('Built-in simulator disabled (SIMULATOR_ENABLED=false)')
    return
  }
  if (timer) return
  logger.info(`Built-in simulator running every ${env.SIMULATOR_INTERVAL_MS}ms (1 tick = 1 simulated hour)`)
  timer = setInterval(() => {
    void tick().catch((e) => logger.error('Simulator tick failed', { message: (e as Error).message }))
  }, env.SIMULATOR_INTERVAL_MS)
}

export function stopSimulator() {
  if (timer) clearInterval(timer)
  timer = null
}

/**
 * Decide an animal's disease trajectory the first time we see it.
 *
 * Roughly one animal in fourteen is seeded into an outbreak, staggered so they
 * do not all reach clinical onset together — an outbreak where every animal
 * spikes on the same tick would make the detector look far better than it is.
 */
function planFor(animalId: string, index: number, stress: number): Infection | null {
  const existing = infections.get(animalId)
  if (existing !== undefined) return existing

  let plan: Infection | null = null
  if (stress > 0.7) {
    // Genuinely sick at boot — adopt it mid-course rather than restarting the
    // disease. Clinical onset is staggered per animal so a herd that was seeded
    // with several sick cows does not turn the whole console red on one tick.
    // The 0.7 floor matters: the seed also carries animals with moderate stress
    // from non-FMD dataset labels, and treating those as active FMD infections
    // would leave the demo showing an epidemic instead of surveillance.
    const stagger = (index * 17) % 48
    plan = { tInfect: epoch - 90 + stagger, tClinical: epoch + 12 + stagger, k: 24, peak: 0.95 }
  } else if (index % 16 === 3) {
    // A slow trickle of new infections, so there is always something emerging
    // for the early-warning path to catch while the demo is open.
    const offset = 60 + (index * 37) % 260
    plan = { tInfect: epoch + offset, tClinical: epoch + offset + 96, k: 24, peak: 0.92 }
  }
  infections.set(animalId, plan)
  return plan
}

async function tick() {
  const animals = await prisma.animal.findMany({
    where: { active: true },
    select: {
      id: true, farmId: true, stress: true, posX: true, posZ: true,
      device: { select: { id: true, gatewayId: true, spreadingFactor: true, rssi: true, snr: true } },
    },
    orderBy: { id: 'asc' },
  })
  if (!animals.length) return

  epoch++
  const farmAgg = new Map<string, { risk: number; temp: number; heart: number; n: number }>()

  for (let i = 0; i < animals.length; i++) {
    const a = animals[i]
    const rand = () => Math.random()
    const plan = planFor(a.id, i, a.stress)
    const severity = clamp(severityAt(plan, epoch), 0, 1)
    const env_ = weatherAt(epoch, rand)

    const v = sampleVitals(Date.now() + i * 97, { stress: severity, env: env_, epoch })

    // Persist the trajectory's current severity so it survives a restart and so
    // the digital twin has something to colour by during warm-up.
    await prisma.animal.update({ where: { id: a.id }, data: { stress: severity } })

    const deviceId = a.device?.id ?? `SIM-${a.id}`
    const sf = a.device?.spreadingFactor ?? 9
    const { risk } = await ingestReading({
      deviceId,
      farmId: a.farmId,
      animalId: a.id,
      reading: v,
      link: a.device
        ? {
            gatewayId: a.device.gatewayId ?? undefined,
            // Link quality wanders; a weak link is a normal field condition,
            // not a fault, and the network page should show that texture.
            rssi: Math.round(clamp((a.device.rssi ?? -75) + (rand() - 0.5) * 6, -125, -40)),
            snr: +clamp((a.device.snr ?? 9) + (rand() - 0.5) * 2, -20, 12).toFixed(1),
            spreadingFactor: sf,
            queueDepth: 0,
            airtimeMs: sf === 7 ? 118 : sf === 8 ? 216 : sf === 9 ? 390 : sf === 10 ? 698 : sf === 11 ? 1561 : 2793,
          }
        : undefined,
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
        epoch,
        risk: +(agg.risk / agg.n).toFixed(2),
        temp: +(agg.temp / agg.n).toFixed(2),
        heart: +(agg.heart / agg.n).toFixed(2),
      },
    })
  }
}
