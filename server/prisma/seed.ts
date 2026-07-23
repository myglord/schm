/**
 * Seed the SCHM database.
 *
 * - Demo users covering every role (same credentials as the frontend mock).
 * - A herd built from a REAL public cattle dataset
 *   (prisma/data/animal_disease_prediction.csv — the "Cow" rows), enriched with
 *   the simulator's seeded vitals/risk engine.
 * - Seed alerts + a trial subscription + a couple of invoices.
 *
 * Idempotent: safe to re-run. Uses upserts keyed on stable ids/emails.
 */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { writeFileSync } from 'node:fs'
import crypto from 'node:crypto'
import bcrypt from 'bcryptjs'
import { PrismaClient, type Prisma } from '@prisma/client'
import { sampleVitals, riskScore, riskBand, seeded } from '../src/domain/telemetry.js'

const prisma = new PrismaClient()
const __dirname = dirname(fileURLToPath(import.meta.url))

const sha256 = (s: string) => crypto.createHash('sha256').update(s).digest('hex')

type CsvCow = { breed: string; age: number; temp: number; heart: number; disease: string }

/** Parse the "Cow" rows out of the public dataset. */
function loadCows(): CsvCow[] {
  const raw = readFileSync(join(__dirname, 'data', 'animal_disease_prediction.csv'), 'utf8')
  const [header, ...lines] = raw.trim().split('\n')
  const cols = header.split(',')
  const idx = (name: string) => cols.indexOf(name)
  const iType = idx('Animal_Type')
  const iBreed = idx('Breed')
  const iAge = idx('Age')
  const iTemp = idx('Body_Temperature')
  const iHeart = idx('Heart_Rate')
  const iDisease = idx('Disease_Prediction')

  const cows: CsvCow[] = []
  for (const line of lines) {
    // naive CSV split is fine — this dataset has no quoted commas
    const c = line.split(',')
    if (c[iType]?.trim() !== 'Cow') continue
    cows.push({
      breed: c[iBreed]?.trim() || 'Crossbred',
      age: Number(c[iAge]) || 3,
      temp: parseFloat((c[iTemp] || '').replace('°C', '')) || 38.6,
      heart: Number(c[iHeart]) || 62,
      disease: c[iDisease]?.trim() || 'Healthy',
    })
  }
  return cows
}

const NAMES = [
  'Gauri', 'Lakshmi', 'Nandini', 'Radha', 'Ganga', 'Kamala', 'Meera', 'Tulsi',
  'Shyama', 'Bhoomi', 'Kaveri', 'Amba', 'Devi', 'Saraswati', 'Parvati', 'Indira',
  'Chandni', 'Rukmini', 'Sita', 'Anjali', 'Vasudha', 'Yamuna', 'Kalindi', 'Rohini',
  'Padma', 'Mohini', 'Sharda', 'Vaishali', 'Menaka', 'Damini', 'Charu', 'Ahalya',
  'Bindiya', 'Chameli', 'Dhara', 'Esha', 'Falguni', 'Gagana', 'Heera', 'Ila',
  'Jaya', 'Kirti', 'Lalita', 'Madhavi', 'Nayana', 'Omisha', 'Pallavi', 'Ragini',
]

const BARNS = ['Barn_A', 'Barn_B', 'Pasture'] as const

/** Diseases whose signature we treat as elevated FMD-like stress. */
const HIGH_STRESS = /Foot and Mouth|Respiratory|Pneumonia|Influenza|Tuberculosis/i
const MID_STRESS = /Diarrhea|Mastitis|Johne|Salmonell|Coccidiosis|Leukemia/i

const FMD = /Foot and Mouth/i

/** Map a dataset disease label to a hidden 0..1 stress driver. */
function stressFor(disease: string, r: () => number): number {
  if (FMD.test(disease)) return 0.95 + r() * 0.04 // near-certain "high" band
  if (HIGH_STRESS.test(disease)) return 0.72 + r() * 0.24 // spread of watch/high
  if (MID_STRESS.test(disease)) return 0.34 + r() * 0.22
  return 0.05 + r() * 0.16
}

/** Order sick animals first so the demo herd includes the interesting cases. */
function severityRank(disease: string): number {
  if (FMD.test(disease)) return 3
  if (HIGH_STRESS.test(disease)) return 2
  if (MID_STRESS.test(disease)) return 1
  return 0
}

async function main() {
  const cows = loadCows()
  // Interleave: a few sick cases up front, then the rest, for a realistic mix.
  cows.sort((a, b) => severityRank(b.disease) - severityRank(a.disease))
  console.log(`Loaded ${cows.length} real cattle rows from the public dataset.`)

  const passwordHash = await bcrypt.hash('demo123', 10)

  // --- Farm + subscription ----------------------------------------------------
  const farm = await prisma.farm.upsert({
    where: { id: 'farm-green-valley' },
    update: {},
    create: {
      id: 'farm-green-valley',
      name: 'Green Valley Dairy',
      location: 'Ludhiana, Punjab',
    },
  })

  await prisma.subscription.upsert({
    where: { farmId: farm.id },
    update: {},
    create: {
      farmId: farm.id,
      plan: 'professional',
      cycle: 'yearly',
      status: 'active',
      seats: 8,
      currentPeriodEnd: new Date(Date.now() + 300 * 864e5),
    },
  })

  // A second farm so super_admin / researcher have cross-farm context.
  const hq = await prisma.farm.upsert({
    where: { id: 'farm-schm-hq' },
    update: {},
    create: { id: 'farm-schm-hq', name: 'SCHM HQ', location: 'Bengaluru' },
  })

  // --- Demo users (mirror the frontend DEMO_USERS) ---------------------------
  const demoUsers: Array<Prisma.UserCreateInput & { id: string }> = [
    { id: 'u1', name: 'Musenge Wa Musenge', email: 'mmyglord3@gmail.com', role: 'farm_owner', farm: { connect: { id: farm.id } } },
    { id: 'u2', name: 'Dr. Anand Rao', email: 'vet@schm.in', role: 'veterinarian', farm: { connect: { id: farm.id } } },
    { id: 'u3', name: 'Priya Sharma', email: 'admin@schm.in', role: 'super_admin', farm: { connect: { id: hq.id } } },
    { id: 'u4', name: 'Mohan Das', email: 'staff@schm.in', role: 'farm_staff', farm: { connect: { id: farm.id } } },
    { id: 'u5', name: 'Dr. Meera Iyer', email: 'research@schm.in', role: 'researcher', farm: { connect: { id: hq.id } } },
  ]
  for (const u of demoUsers) {
    await prisma.user.upsert({
      where: { id: u.id },
      update: { name: u.name, email: u.email, role: u.role },
      create: { ...u, passwordHash, emailVerified: true },
    })
  }

  // --- Herd from the real dataset --------------------------------------------
  // Wipe prior herd for a clean, deterministic reseed.
  await prisma.vitals.deleteMany({ where: { animal: { farmId: farm.id } } })
  await prisma.alert.deleteMany({ where: { farmId: farm.id } })
  await prisma.animal.deleteMany({ where: { farmId: farm.id } })

  const r = seeded(7)
  const herdSize = Math.min(NAMES.length, cows.length)
  const highRiskAnimals: Array<{ id: string; name: string; disease: string; risk: number; vitals: ReturnType<typeof sampleVitals> }> = []

  for (let i = 0; i < herdSize; i++) {
    const cow = cows[i]
    const name = NAMES[i]
    const barn = BARNS[i % 3]
    const stress = stressFor(cow.disease, r)
    const vitals = sampleVitals(1000 + i, stress)
    // Anchor to the real dataset row, but only ever nudge vitals UP toward the
    // measured value (a sick cow's real fever shouldn't be averaged away).
    vitals.temp = +Math.max(vitals.temp, cow.temp - 0.4).toFixed(2)
    vitals.heart = Math.max(vitals.heart, cow.heart - 6)
    const risk = riskScore(vitals)
    const band = riskBand(risk)
    const id = `A-${2200 + i}`

    const posX = (barn === 'Barn_A' ? -22 : barn === 'Barn_B' ? 22 : 0) + (r() - 0.5) * 26
    const posZ = (barn === 'Pasture' ? 18 : -14) + (r() - 0.5) * 20

    await prisma.animal.create({
      data: {
        id,
        farmId: farm.id,
        name,
        breed: cow.breed,
        ageMonths: Math.max(12, Math.round(cow.age * 12)),
        barn,
        posX: +posX.toFixed(2),
        posZ: +posZ.toFixed(2),
        stress: +stress.toFixed(3),
        vaccinated: new Date(i % 4 === 0 ? '2026-01-12' : '2026-04-03'),
        risk,
        band,
        lastTemp: vitals.temp,
        lastHeart: vitals.heart,
        lastSeenAt: new Date(),
        vitals: {
          create: {
            temp: vitals.temp,
            heart: vitals.heart,
            resp: vitals.resp,
            rumination: vitals.rumination,
            activity: vitals.activity,
            humidity: vitals.humidity,
            ammonia: vitals.ammonia,
            battery: vitals.battery,
            signal: vitals.signal,
            risk,
          },
        },
      },
    })

    if (band === 'high') highRiskAnimals.push({ id, name, disease: cow.disease, risk, vitals })
  }
  console.log(`Seeded ${herdSize} animals (${highRiskAnimals.length} high-risk from real disease labels).`)

  // --- IoT devices: one sensor collar per animal -----------------------------
  await prisma.device.deleteMany({ where: { farmId: farm.id } })
  const seededAnimals = await prisma.animal.findMany({
    where: { farmId: farm.id },
    select: { id: true },
    orderBy: { id: 'asc' },
  })
  const deviceKeys: Array<{ deviceId: string; animalId: string; key: string }> = []
  for (const a of seededAnimals) {
    // Deterministic key so re-seeds keep the simulator working without edits.
    const key = 'dev_' + sha256(`schm-device-${a.id}`).slice(0, 40)
    const deviceId = `DEV-${a.id}`
    await prisma.device.create({
      data: {
        id: deviceId,
        farmId: farm.id,
        animalId: a.id,
        type: 'collar',
        status: 'provisioned',
        keyHash: sha256(key),
        firmware: '1.4.2',
        battery: 100,
        signal: 98,
      },
    })
    deviceKeys.push({ deviceId, animalId: a.id, key })
  }
  writeFileSync(
    join(__dirname, 'data', 'devices.keys.json'),
    JSON.stringify({ ingestUrl: 'http://localhost:4000/api/v1/ingest/telemetry', devices: deviceKeys }, null, 2),
  )
  console.log(`Provisioned ${deviceKeys.length} IoT collar devices → prisma/data/devices.keys.json`)

  // --- Alerts (real high-risk animals + a couple of seeded ones) -------------
  const seedAlerts: Prisma.AlertCreateManyInput[] = highRiskAnimals.slice(0, 4).map((a, k) => ({
    farmId: farm.id,
    animalId: a.id,
    kind: 'fmd_risk',
    severity: a.risk >= 68 ? 'high' : 'watch',
    title: /Foot and Mouth/i.test(a.disease) ? 'FMD prodrome signature' : 'Elevated disease risk',
    body: `${a.name} (${a.id}): dataset flag "${a.disease}" · risk ${a.risk}, temp ${a.vitals.temp}°C, rumination ${a.vitals.rumination} min/hr.`,
    read: false,
    createdAt: new Date(Date.now() - (k + 1) * 1000 * 60 * 37),
  }))
  seedAlerts.push({
    farmId: farm.id,
    animalId: null,
    kind: 'sensor_offline',
    severity: 'info',
    title: 'Collar battery low',
    body: 'A collar dropped below 12%. Swap at next milking.',
    read: true,
    createdAt: new Date(Date.now() - 1000 * 60 * 60 * 5),
  })
  if (seedAlerts.length) await prisma.alert.createMany({ data: seedAlerts })
  console.log(`Seeded ${seedAlerts.length} alerts.`)

  // --- Invoices ---------------------------------------------------------------
  await prisma.invoice.deleteMany({ where: { farmId: farm.id } })
  await prisma.invoice.createMany({
    data: [
      {
        farmId: farm.id, number: 'SCHM-2026-0001', plan: 'professional', cycle: 'yearly',
        amount: 2399 * 12 * 100, currency: 'INR', status: 'paid',
        issuedAt: new Date('2026-01-05'), paidAt: new Date('2026-01-05'),
      },
    ],
  })

  console.log('✔ Seed complete.')
}

main()
  .catch((e) => {
    console.error(e)
    process.exit(1)
  })
  .finally(() => prisma.$disconnect())
