/**
 * Standalone IoT device fleet simulator.
 *
 * Emulates real sensor collars: each device holds its own API key, keeps a
 * private stress state, and POSTs a telemetry reading to the ingest endpoint on
 * an interval — exactly as physical hardware in the field would. Run it in a
 * separate terminal from the API server:
 *
 *   SIMULATOR_ENABLED=false npm run dev        # disable the in-process sim
 *   npm run devices                            # run this fleet instead
 *
 * Flags (env):
 *   INGEST_URL   override endpoint (default from devices.keys.json)
 *   INTERVAL_MS  per-device send interval (default 2000)
 *   FLEET_SIZE   cap number of simulated collars (default: all)
 */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const __dirname = dirname(fileURLToPath(import.meta.url))
const KEYS_PATH = join(__dirname, '..', 'prisma', 'data', 'devices.keys.json')

type DeviceKey = { deviceId: string; animalId: string; key: string }
type KeysFile = { ingestUrl: string; devices: DeviceKey[] }

// --- local seeded RNG so each collar has a stable but distinct signature ------
function seeded(seed: number) {
  let s = Math.floor(seed) % 2147483647
  if (s <= 0) s += 2147483646
  return () => ((s = (s * 16807) % 2147483647), (s - 1) / 2147483646)
}
const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v))

type Collar = { key: DeviceKey; stress: number; rng: () => number }

function sample(stress: number, rng: () => number) {
  const wobble = (base: number, amp: number) => base + (rng() - 0.5) * amp
  return {
    temp: +wobble(38.6 + stress * 1.9, 0.3).toFixed(2),
    heart: Math.round(wobble(62 + stress * 26, 6)),
    resp: Math.round(wobble(28 + stress * 16, 4)),
    // Healthy 25.70 ± 2.02 min/hr, -60.91 % at full prodrome (PMC9503682).
    rumination: Math.max(0, Math.round(wobble(25.7 - stress * 15.66, 7))),
    activity: Math.max(0, Math.round(wobble(58 - stress * 30, 12))),
    humidity: Math.round(wobble(64, 8)),
    ammonia: +wobble(11 + stress * 9, 3).toFixed(1),
    battery: Math.round(wobble(84, 4)),
    signal: Math.round(wobble(92 - stress * 20, 6)),
  }
}

async function main() {
  let keysFile: KeysFile
  try {
    keysFile = JSON.parse(readFileSync(KEYS_PATH, 'utf8'))
  } catch {
    console.error(`Cannot read ${KEYS_PATH}. Run "npm run seed" first to provision devices.`)
    process.exit(1)
  }

  const ingestUrl = process.env.INGEST_URL ?? keysFile.ingestUrl
  const intervalMs = Number(process.env.INTERVAL_MS ?? 2000)
  const fleetSize = process.env.FLEET_SIZE ? Number(process.env.FLEET_SIZE) : keysFile.devices.length

  const collars: Collar[] = keysFile.devices.slice(0, fleetSize).map((key, i) => ({
    key,
    // ~1 in 12 collars starts elevated, mimicking incubating illness in the field
    stress: i % 12 === 3 ? 0.6 + Math.random() * 0.3 : 0.05 + Math.random() * 0.2,
    rng: seeded(1000 + i),
  }))

  console.log(`🛰  IoT fleet online: ${collars.length} collars → ${ingestUrl} every ${intervalMs}ms`)

  let sent = 0
  let failed = 0

  async function pushOne(c: Collar) {
    // random-walk the collar's own stress; elevated ones drift upward
    const drift = c.stress > 0.55 ? 0.004 : 0
    c.stress = clamp(c.stress + (Math.random() - 0.5) * 0.02 + drift, 0.02, 0.98)
    const reading = sample(c.stress, c.rng)
    try {
      const res = await fetch(ingestUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Device-Key': c.key.key },
        body: JSON.stringify({ animalId: c.key.animalId, ...reading }),
      })
      if (res.ok) sent++
      else {
        failed++
        if (failed <= 3) console.error(`  ✖ ${c.key.deviceId}: HTTP ${res.status}`)
      }
    } catch (e) {
      failed++
      if (failed <= 3) console.error(`  ✖ ${c.key.deviceId}: ${(e as Error).message}`)
    }
  }

  // Stagger sends across the interval so the server sees a steady stream.
  const step = Math.max(5, Math.floor(intervalMs / collars.length))
  setInterval(() => {
    collars.forEach((c, i) => setTimeout(() => void pushOne(c), i * step))
  }, intervalMs)

  setInterval(() => {
    console.log(`   sent=${sent} failed=${failed} (${new Date().toLocaleTimeString()})`)
  }, 10_000)

  const bye = () => {
    console.log(`\n🛰  Fleet offline. Total sent=${sent} failed=${failed}`)
    process.exit(0)
  }
  process.on('SIGINT', bye)
  process.on('SIGTERM', bye)
}

main()
