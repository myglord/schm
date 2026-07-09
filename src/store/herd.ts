import { create } from 'zustand'
import { sampleVitals, riskScore, riskBand, type Vitals, type RiskBand } from '@/lib/telemetry'
import { seeded, clamp } from '@/lib/utils'

export type Animal = {
  id: string
  name: string
  breed: string
  ageMonths: number
  barn: 'Barn A' | 'Barn B' | 'Pasture'
  pos: { x: number; z: number } // metres, for the digital twin
  stress: number // hidden 0..1 driver of the simulation
  vitals: Vitals
  risk: number
  band: RiskBand
  vaccinated: string
  history: Vitals[] // ring buffer, newest last
  riskHistory: number[]
}

export type Alert = {
  id: string
  animalId: string
  kind: 'fmd_risk' | 'sensor_offline' | 'geofence' | 'vet_note'
  title: string
  body: string
  ts: number
  read: boolean
  severity: 'high' | 'watch' | 'info'
}

const NAMES = [
  'Gauri', 'Lakshmi', 'Nandini', 'Radha', 'Ganga', 'Kamala', 'Meera', 'Tulsi',
  'Shyama', 'Bhoomi', 'Kaveri', 'Amba', 'Devi', 'Saraswati', 'Parvati', 'Indira',
  'Chandni', 'Rukmini', 'Sita', 'Anjali', 'Vasudha', 'Yamuna', 'Kalindi', 'Rohini',
  'Padma', 'Mohini', 'Sharda', 'Vaishali', 'Menaka', 'Damini', 'Charu', 'Ahalya',
  'Bindiya', 'Chameli', 'Dhara', 'Esha', 'Falguni', 'Gagana', 'Heera', 'Ila',
  'Jaya', 'Kirti', 'Lalita', 'Madhavi', 'Nayana', 'Omisha', 'Pallavi', 'Ragini',
]
const BREEDS = ['Holstein-Friesian cross', 'Gir', 'Sahiwal', 'Murrah buffalo', 'Jersey cross']

const HISTORY_LEN = 120

function makeHerd(): Animal[] {
  const r = seeded(7)
  return NAMES.map((name, i) => {
    // two animals are incubating FMD; one is borderline
    const stress = i === 7 ? 0.78 : i === 23 ? 0.62 : i === 31 ? 0.42 : 0.06 + r() * 0.18
    const barn = i % 3 === 0 ? 'Barn A' : i % 3 === 1 ? 'Barn B' : 'Pasture'
    const vitals = sampleVitals(1000 + i, stress)
    const risk = riskScore(vitals)
    return {
      id: `A-${2200 + i}`,
      name,
      breed: BREEDS[i % BREEDS.length],
      ageMonths: 24 + Math.floor(r() * 60),
      barn,
      pos: {
        x: (barn === 'Barn A' ? -22 : barn === 'Barn B' ? 22 : 0) + (r() - 0.5) * 26,
        z: (barn === 'Pasture' ? 18 : -14) + (r() - 0.5) * 20,
      },
      stress,
      vitals,
      risk,
      band: riskBand(risk),
      vaccinated: i % 4 === 0 ? '2026-01-12' : '2026-04-03',
      history: [vitals],
      riskHistory: [risk],
    }
  })
}

type HerdState = {
  animals: Animal[]
  alerts: Alert[]
  herdTrend: Array<{ t: number; temp: number; heart: number; risk: number; rumination: number }>
  selectedId: string | null
  select: (id: string | null) => void
  markRead: (id: string) => void
  markAllRead: () => void
  tick: () => void
}

let seq = 0

export const useHerd = create<HerdState>((set, get) => ({
  animals: makeHerd(),
  alerts: [
    {
      id: 'al-seed-1',
      animalId: 'A-2207',
      kind: 'fmd_risk',
      title: 'FMD prodrome signature',
      body: 'Tulsi (A-2207): fever trend + rumination collapse over 36h. Isolation advised.',
      ts: Date.now() - 1000 * 60 * 42,
      read: false,
      severity: 'high',
    },
    {
      id: 'al-seed-2',
      animalId: 'A-2223',
      kind: 'fmd_risk',
      title: 'Rising risk score',
      body: 'Kalindi (A-2223) crossed the watch threshold. Vet review queued.',
      ts: Date.now() - 1000 * 60 * 118,
      read: false,
      severity: 'watch',
    },
    {
      id: 'al-seed-3',
      animalId: 'A-2214',
      kind: 'sensor_offline',
      title: 'Collar battery low',
      body: 'Saraswati (A-2214): collar at 11%. Swap at next milking.',
      ts: Date.now() - 1000 * 60 * 60 * 5,
      read: true,
      severity: 'info',
    },
  ],
  herdTrend: [],
  selectedId: null,

  select: (id) => set({ selectedId: id }),

  markRead: (id) =>
    set((s) => ({ alerts: s.alerts.map((a) => (a.id === id ? { ...a, read: true } : a)) })),

  markAllRead: () => set((s) => ({ alerts: s.alerts.map((a) => ({ ...a, read: true })) })),

  tick: () => {
    const { animals, alerts, herdTrend } = get()
    const newAlerts: Alert[] = []

    const next = animals.map((a, i) => {
      // stress random-walks; the seeded sick animals keep climbing slowly
      const drift = a.stress > 0.55 ? 0.004 : 0
      const stress = clamp(a.stress + (Math.random() - 0.5) * 0.02 + drift, 0.02, 0.95)
      const vitals = sampleVitals(Date.now() + i * 97, stress)
      const risk = riskScore(vitals)
      const band = riskBand(risk)

      if (band === 'high' && a.band !== 'high') {
        newAlerts.push({
          id: `al-${Date.now()}-${seq++}`,
          animalId: a.id,
          kind: 'fmd_risk',
          title: 'FMD risk crossed high threshold',
          body: `${a.name} (${a.id}) risk hit ${risk}. Temp ${vitals.temp}°C, rumination ${vitals.rumination} min/hr.`,
          ts: Date.now(),
          read: false,
          severity: 'high',
        })
      }

      const history = [...a.history.slice(-(HISTORY_LEN - 1)), vitals]
      const riskHistory = [...a.riskHistory.slice(-(HISTORY_LEN - 1)), risk]
      // grazing drift for the twin
      const pos = {
        x: clamp(a.pos.x + (Math.random() - 0.5) * 0.3, -44, 44),
        z: clamp(a.pos.z + (Math.random() - 0.5) * 0.3, -30, 34),
      }
      return { ...a, stress, vitals, risk, band, history, riskHistory, pos }
    })

    const avg = (f: (a: Animal) => number) =>
      +(next.reduce((s, a) => s + f(a), 0) / next.length).toFixed(2)

    set({
      animals: next,
      alerts: [...newAlerts, ...alerts].slice(0, 60),
      herdTrend: [
        ...herdTrend.slice(-59),
        {
          t: Date.now(),
          temp: avg((a) => a.vitals.temp),
          heart: avg((a) => a.vitals.heart),
          risk: avg((a) => a.risk),
          rumination: avg((a) => a.vitals.rumination),
        },
      ],
    })
  },
}))

/** Start the 1 Hz farm simulation exactly once (module-level guard survives HMR). */
let timer: ReturnType<typeof setInterval> | null = null
export function startSimulation() {
  if (timer) return
  timer = setInterval(() => useHerd.getState().tick(), 1000)
}
