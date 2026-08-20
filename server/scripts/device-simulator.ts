/**
 * Standalone IoT collar fleet — SCHMF Layer 1 + Layer 2 in a separate process.
 *
 * Each collar is an independent device: its own API key, its own disease state,
 * its own radio link, its own on-board buffer. It POSTs to the public ingest
 * endpoint over HTTP exactly as field hardware would, with no privileged access
 * to the server's internals. Run it instead of the built-in simulator:
 *
 *   SIMULATOR_ENABLED=false npm run dev        # API without the in-process sim
 *   npm run devices                            # this fleet drives the herd
 *
 * ── What this exercises that the in-process simulator cannot ──────────────
 *   • the real HTTP ingest path, device-key auth and request validation
 *   • EDGE PROCESSING — collars run their own outlier gate and smoothing before
 *     transmitting, which is the paper's "local edge processing minimises
 *     bandwidth requirements"
 *   • STORE-AND-FORWARD — when a gateway goes down the collars behind it buffer
 *     readings on-device and replay the whole backlog, in timestamp order, once
 *     the link returns. Nothing is lost; it arrives late.
 *   • DUTY CYCLE — transmissions are costed in LoRa airtime by spreading factor,
 *     and a collar that would breach its 1 % allowance defers instead of sending.
 *
 * Flags (env):
 *   INGEST_URL    override endpoint (default from devices.keys.json)
 *   INTERVAL_MS   per-device send interval (default 1000)
 *   FLEET_SIZE    cap the number of simulated collars (default: all)
 *   OUTAGE_EVERY  epochs between simulated gateway outages (default 240, 0 = off)
 *   OUTAGE_LEN    epochs an outage lasts (default 25)
 */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

import { clamp, sampleVitals, seeded, type Vitals } from '../src/domain/telemetry.js'
import { severityAt, weatherAt, type Infection } from '../src/domain/fmd.js'
import { Ewma, IqrGate } from '../src/domain/preprocess.js'

const __dirname = dirname(fileURLToPath(import.meta.url))
const KEYS_PATH = join(__dirname, '..', 'prisma', 'data', 'devices.keys.json')

type DeviceKey = { deviceId: string; animalId: string; key: string }
type KeysFile = {
  ingestUrl: string
  batchUrl?: string
  airtimeMsBySpreadingFactor?: Record<string, number>
  devices: DeviceKey[]
}

const AIRTIME_MS: Record<number, number> = { 7: 118, 8: 216, 9: 390, 10: 698, 11: 1561, 12: 2793 }
const DUTY_CYCLE = 0.01

type Buffered = { ts: string; reading: Partial<Vitals> }

/**
 * One collar. Everything here is state a real device would hold in its own
 * flash and RAM — nothing is shared between collars, and nothing is read back
 * from the server.
 */
class Collar {
  readonly rng: () => number
  infection: Infection | null = null
  /** On-device store-and-forward buffer. */
  queue: Buffered[] = []
  /** Airtime spent in the current simulated hour, for duty-cycle accounting. */
  airtimeThisEpochMs = 0
  totalAirtimeMs = 0
  sent = 0
  deferred = 0
  replayed = 0
  /** Uplinks that failed at the transport level and were re-buffered. */
  failed = 0
  /** On-board preprocessing, matching the "edge computing" tier of the paper. */
  private gates = new Map<string, IqrGate>()
  private smooth = new Map<string, Ewma>()

  constructor(
    readonly key: DeviceKey,
    readonly index: number,
    readonly gatewayId: string,
    readonly spreadingFactor: number,
    readonly baseRssi: number,
    readonly baseSnr: number,
    readonly edgeProcessing: boolean,
  ) {
    this.rng = seeded(1000 + index * 7919)
    // Roughly one collar in sixteen carries an infection, with staggered onset.
    if (index % 16 === 3) {
      const offset = 50 + ((index * 37) % 240)
      this.infection = { tInfect: offset, tClinical: offset + 96, k: 24, peak: 0.93 }
    }
  }

  get airtimePerTx() {
    return AIRTIME_MS[this.spreadingFactor] ?? 390
  }

  /**
   * On-device cleaning. A collar has the compute for a rolling median gate and
   * an EWMA but not for a Kalman filter or an LSTM, so it drops obviously bad
   * samples and smooths lightly; the cloud does the rest. This is the split the
   * paper describes, and it is why the server must NOT assume its input is raw.
   */
  edgeClean(reading: Record<string, number>): Record<string, number> {
    if (!this.edgeProcessing) return reading
    const out: Record<string, number> = { ...reading }
    for (const ch of ['temp', 'heart', 'resp', 'rumination', 'activity'] as const) {
      const gate = this.gates.get(ch) ?? new IqrGate(32, 12)
      this.gates.set(ch, gate)
      const v = reading[ch]
      if (v === undefined) continue
      if (gate.isOutlier(v)) {
        // Drop it entirely rather than transmit a value we know is wrong — the
        // server's Kalman filter reconstructs a gap far better than it can
        // recover from a confidently-wrong number.
        delete out[ch]
        continue
      }
      gate.push(v)
      const ew = this.smooth.get(ch) ?? new Ewma(0.6)
      this.smooth.set(ch, ew)
      out[ch] = +ew.push(v).toFixed(3)
    }
    return out
  }

  /**
   * Uplinks this collar may still send in the current simulated hour.
   *
   * One epoch is one simulated hour, and a 1 % duty cycle allows 36 s of
   * airtime in an hour. At SF8 (216 ms) that is ~166 frames; at SF10 (698 ms)
   * only ~51. This is the real reason a store-and-forward backlog drains slowly
   * rather than all at once: the radio is legally allowed to talk for 36 s an
   * hour and no more, whatever the buffer holds.
   */
  budgetRemaining(): number {
    const allowanceMs = 3_600_000 * DUTY_CYCLE
    return Math.max(0, Math.floor((allowanceMs - this.airtimeThisEpochMs) / this.airtimePerTx))
  }

  /** Start a new simulated hour with a fresh allowance. */
  newEpoch() {
    this.airtimeThisEpochMs = 0
  }

  spend(frames: number) {
    const ms = this.airtimePerTx * frames
    this.airtimeThisEpochMs += ms
    this.totalAirtimeMs += ms
  }
}

/**
 * POST that never throws.
 *
 * `fetch` rejects on transport failures — a reset keep-alive socket, a refused
 * connection, a DNS blip — and an uncaught rejection here would unwind `step`
 * and take the in-flight backlog with it, silently losing readings. A collar
 * must treat "the radio did not get through" as an ordinary, expected outcome
 * and hold onto its data, which is the entire point of store-and-forward.
 */
async function post(url: string, key: string, body: unknown): Promise<{ ok: boolean; status: number }> {
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-device-key': key },
      body: JSON.stringify(body),
    })
    return { ok: res.ok, status: res.status }
  } catch {
    return { ok: false, status: 0 }
  }
}

function num(name: string, fallback: number) {
  const v = Number(process.env[name])
  return Number.isFinite(v) ? v : fallback
}

async function main() {
  let keys: KeysFile
  try {
    keys = JSON.parse(readFileSync(KEYS_PATH, 'utf8')) as KeysFile
  } catch {
    console.error(`Could not read ${KEYS_PATH}. Run \`npm run seed\` first — it provisions the fleet and writes the keys.`)
    process.exit(1)
  }

  const ingestUrl = process.env.INGEST_URL ?? keys.ingestUrl
  // Derive the batch endpoint FROM the single endpoint whenever INGEST_URL is
  // overridden. Falling back to the seeded batchUrl here would silently point
  // the store-and-forward replay at a different host from the live uplink —
  // which fails only during an outage, i.e. exactly when it matters.
  const batchUrl =
    process.env.BATCH_URL ??
    (process.env.INGEST_URL
      ? ingestUrl.replace(/\/telemetry\/?$/, '/telemetry/batch')
      : keys.batchUrl ?? ingestUrl.replace(/\/telemetry\/?$/, '/telemetry/batch'))
  const intervalMs = num('INTERVAL_MS', 1000)
  const fleetSize = num('FLEET_SIZE', keys.devices.length)
  const outageEvery = num('OUTAGE_EVERY', 240)
  const outageLen = num('OUTAGE_LEN', 25)

  const collars = keys.devices.slice(0, fleetSize).map((k, i) => {
    // Mirror the seed's topology: pastured animals sit on the far gateway at a
    // higher spreading factor, so they are the ones that suffer first.
    const onPasture = i % 3 === 2
    return new Collar(
      k,
      i,
      onPasture ? 'GW-GREEN-02' : 'GW-GREEN-01',
      onPasture ? 10 : 8,
      onPasture ? -104 : -78,
      onPasture ? 2.5 : 9.5,
      true,
    )
  })

  console.log(`SCHM collar fleet — ${collars.length} devices → ${ingestUrl}`)
  console.log(`  backlog replay → ${batchUrl}`)
  console.log(`  interval ${intervalMs}ms · edge processing on · duty cycle ${DUTY_CYCLE * 100}%`)
  console.log(
    outageEvery > 0
      ? `  gateway outages: every ${outageEvery} epochs for ${outageLen} epochs (store-and-forward exercised)`
      : '  gateway outages: disabled',
  )

  let epoch = 0
  const outageUntil = new Map<string, number>()

  setInterval(() => {
    epoch++

    // Schedule an outage on one gateway. Only ONE at a time — a farm losing all
    // backhaul at once is a different (and less interesting) failure mode.
    if (outageEvery > 0 && epoch % outageEvery === 0) {
      const gw = epoch % (outageEvery * 2) === 0 ? 'GW-GREEN-01' : 'GW-GREEN-02'
      outageUntil.set(gw, epoch + outageLen)
      console.log(`  ⚠ epoch ${epoch}: ${gw} went down — collars behind it are now buffering`)
    }

    for (const c of collars) {
      void step(c, epoch, ingestUrl, batchUrl, outageUntil).catch((e) => {
        // `post` swallows transport failures, so anything reaching here is a
        // genuine bug rather than a flaky radio — say so instead of hiding it.
        console.error(`collar ${c.key.deviceId} step error:`, (e as Error).message)
      })
    }

    if (epoch % 60 === 0) {
      const queued = collars.reduce((s, c) => s + c.queue.length, 0)
      const sent = collars.reduce((s, c) => s + c.sent, 0)
      const replayed = collars.reduce((s, c) => s + c.replayed, 0)
      const deferred = collars.reduce((s, c) => s + c.deferred, 0)
      const failed = collars.reduce((s, c) => s + c.failed, 0)
      const airtime = collars.reduce((s, c) => s + c.totalAirtimeMs, 0)
      console.log(
        `  epoch ${epoch}: ${sent} sent · ${replayed} replayed · ${queued} buffered · ${deferred} deferred on duty cycle · ${failed} uplinks retried · ${(airtime / 1000).toFixed(1)}s airtime`,
      )
    }
  }, intervalMs)
}

async function step(
  c: Collar,
  epoch: number,
  ingestUrl: string,
  batchUrl: string,
  outageUntil: Map<string, number>,
) {
  // --- Layer 1: sense -------------------------------------------------------
  const severity = clamp(severityAt(c.infection, epoch), 0, 1)
  const env = weatherAt(epoch, c.rng)
  const v = sampleVitals(Date.now() + c.index * 97 + epoch, { stress: severity, env, epoch })

  const raw: Record<string, number> = {
    temp: v.temp, heart: v.heart, hrv: v.hrv, resp: v.resp, rumination: v.rumination,
    activity: v.activity, feeding: v.feeding, steps: v.steps, distance: v.distance,
    lat: v.lat, lon: v.lon,
    ambientTemp: v.ambientTemp, humidity: v.humidity, ammonia: v.ammonia, airQuality: v.airQuality,
    battery: v.battery, signal: v.signal,
  }
  const reading = c.edgeClean(raw)
  const ts = new Date().toISOString()

  // --- Layer 2: a new simulated hour, a fresh duty-cycle allowance ---------
  c.newEpoch()

  // --- Layer 2: is the uplink there? ---------------------------------------
  const down = (outageUntil.get(c.gatewayId) ?? 0) > epoch
  if (down) {
    // Store-and-forward. A real collar has finite flash; drop the OLDEST
    // reading when full, because the newest data is what a health decision
    // needs most.
    c.queue.push({ ts, reading })
    if (c.queue.length > 500) c.queue.shift()
    return
  }

  const link = {
    gatewayId: c.gatewayId,
    rssi: Math.round(clamp(c.baseRssi + (c.rng() - 0.5) * 8, -125, -40)),
    snr: +clamp(c.baseSnr + (c.rng() - 0.5) * 3, -20, 12).toFixed(1),
    spreadingFactor: c.spreadingFactor,
    queueDepth: c.queue.length,
    airtimeMs: c.airtimePerTx,
  }

  // The live reading always gets the first frame of the hour's allowance — a
  // backlog must never starve the current health reading, which is the one an
  // alert would be raised from.
  if (c.budgetRemaining() < 1) {
    c.queue.push({ ts, reading })
    c.deferred++
    return
  }

  const res = await post(ingestUrl, c.key.key, { ...reading, ts, link })
  if (!res.ok) {
    // The uplink failed. Buffer it and try again next epoch — exactly what the
    // collar does during a gateway outage.
    c.queue.push({ ts, reading })
    c.failed++
    return
  }
  c.sent++
  c.spend(1)

  // --- Layer 2: drain the backlog with whatever airtime is left ------------
  // In timestamp order, and only as many frames as the duty cycle allows this
  // hour. After a long outage the buffer therefore takes several simulated
  // hours to clear, which is exactly what happens in the field.
  if (c.queue.length) {
    const frames = Math.min(c.queue.length, c.budgetRemaining(), 200)
    if (frames > 0) {
      const backlog = c.queue.splice(0, frames)
      const batch = await post(batchUrl, c.key.key, {
        readings: backlog.map((b) => ({ ...b.reading, ts: b.ts, link: { ...link, queueDepth: c.queue.length } })),
      })
      if (!batch.ok) {
        // Put it back, at the FRONT, so timestamp order survives the retry.
        c.queue.unshift(...backlog)
        c.failed++
        return
      }
      c.replayed += backlog.length
      c.spend(backlog.length)
    }
  }
}

void main()
