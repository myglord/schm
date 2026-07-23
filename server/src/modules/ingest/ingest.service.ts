import { prisma } from '../../db.js'
import { riskScore, riskBand, type Vitals } from '../../domain/telemetry.js'
import { hub } from '../../realtime/hub.js'
import { classifyReading } from '../ai/model.js'

export type Reading = {
  temp: number
  heart: number
  resp: number
  rumination: number
  activity: number
  humidity: number
  ammonia: number
  battery: number
  signal: number
}

/**
 * The single path every telemetry sample flows through — whether it arrives
 * from a real device POST or the built-in simulator. Persists the reading,
 * recomputes risk, raises an alert on a band escalation, updates the device
 * heartbeat, and broadcasts to live console clients.
 */
export async function ingestReading(params: {
  deviceId: string
  farmId: string
  animalId: string
  reading: Reading
  at?: Date
}) {
  const { deviceId, farmId, animalId, reading } = params
  const at = params.at ?? new Date()

  const animal = await prisma.animal.findFirst({
    where: { id: animalId, farmId },
    select: { id: true, name: true, band: true, stress: true },
  })
  if (!animal) throw new Error(`Unknown animal ${animalId} for farm ${farmId}`)

  const vitals: Vitals = { t: at.getTime(), ...reading }
  const risk = riskScore(vitals)
  const band = riskBand(risk)

  // ML inference alongside the heuristic score (Phase 5 model).
  const ml = classifyReading(vitals)

  // Persist the raw sample.
  await prisma.vitals.create({
    data: {
      animalId,
      t: at,
      temp: reading.temp,
      heart: reading.heart,
      resp: reading.resp,
      rumination: reading.rumination,
      activity: reading.activity,
      humidity: reading.humidity,
      ammonia: reading.ammonia,
      battery: reading.battery,
      signal: reading.signal,
      risk,
    },
  })

  // Update denormalised latest-reading fields on the animal.
  await prisma.animal.update({
    where: { id: animalId },
    data: {
      risk,
      band,
      lastTemp: reading.temp,
      lastHeart: reading.heart,
      lastSeenAt: at,
    },
  })

  // Device heartbeat.
  await prisma.device.update({
    where: { id: deviceId },
    data: { status: 'online', battery: reading.battery, signal: reading.signal, lastSeenAt: at },
  }).catch(() => {})

  // Raise an alert when an animal escalates into the "high" band.
  let raisedAlert: unknown = null
  if (band === 'high' && animal.band !== 'high') {
    raisedAlert = await prisma.alert.create({
      data: {
        farmId,
        animalId,
        kind: 'fmd_risk',
        severity: 'high',
        title: 'FMD risk crossed high threshold',
        body: `${animal.name} (${animalId}) risk hit ${risk}. Temp ${reading.temp}°C, rumination ${reading.rumination} min/hr. ML: ${ml.label} (${(ml.probability * 100).toFixed(0)}%).`,
      },
    })
    hub.publish(farmId, { type: 'alert', farmId, alert: raisedAlert })
  }

  // Broadcast the live reading.
  hub.publish(farmId, {
    type: 'vitals',
    farmId,
    animalId,
    risk,
    band,
    vitals: { ...vitals, ml },
  })

  return { risk, band, ml, alert: raisedAlert }
}
