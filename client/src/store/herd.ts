import { create } from 'zustand'
import { sampleVitals, riskScore, riskBand, type AlertSeverity, type Vitals, type RiskBand } from '@/lib/telemetry'
import { seeded, clamp } from '@/lib/utils'
import { api, openLiveSocket } from '@/lib/api'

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
  kind: 'fmd_risk' | 'anomaly' | 'sensor_offline' | 'gateway_offline' | 'geofence' | 'vet_note'
  title: string
  body: string
  ts: number
  read: boolean
  severity: AlertSeverity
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
      body: 'Kalindi (A-2223) crossed the moderate threshold. Watch through the next milking.',
      ts: Date.now() - 1000 * 60 * 118,
      read: false,
      severity: 'moderate',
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

  markRead: (id) => {
    set((s) => ({ alerts: s.alerts.map((a) => (a.id === id ? { ...a, read: true } : a)) }))
    if (liveStarted) void api.patch(`/alerts/${id}/read`).catch(() => {})
  },

  markAllRead: () => {
    set((s) => ({ alerts: s.alerts.map((a) => ({ ...a, read: true })) }))
    if (liveStarted) void api.post('/alerts/read-all').catch(() => {})
  },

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

// ---------------------------------------------------------------------------
// Live backend sync — hydrate from the API, then apply WebSocket pushes so the
// digital twin and console render real, server-pushed telemetry. Falls back to
// the local simulation when there is no session / the API is unreachable.
// ---------------------------------------------------------------------------

const BARN_LABEL: Record<string, Animal['barn']> = {
  Barn_A: 'Barn A',
  Barn_B: 'Barn B',
  Pasture: 'Pasture',
}

type ApiAnimal = {
  id: string
  name: string
  breed: string
  ageMonths: number
  barn: string
  posX: number
  posZ: number
  stress: number
  risk: number
  band: RiskBand
  lastTemp: number | null
  lastHeart: number | null
  vaccinated: string | null
}

/** Map a backend animal to the store's shape, seeding a full vitals reading. */
function mapAnimal(a: ApiAnimal): Animal {
  const seed = Number(a.id.replace(/\D/g, '')) || 1000
  const vitals = sampleVitals(seed, a.stress)
  if (a.lastTemp != null) vitals.temp = a.lastTemp
  if (a.lastHeart != null) vitals.heart = a.lastHeart
  return {
    id: a.id,
    name: a.name,
    breed: a.breed,
    ageMonths: a.ageMonths,
    barn: BARN_LABEL[a.barn] ?? 'Pasture',
    pos: { x: a.posX, z: a.posZ },
    stress: a.stress,
    vitals,
    risk: a.risk,
    band: a.band,
    vaccinated: a.vaccinated ? a.vaccinated.slice(0, 10) : '—',
    history: [vitals],
    riskHistory: [a.risk],
  }
}

type WsVitals = {
  type: 'vitals'
  animalId: string
  risk: number
  band: RiskBand
  vitals: Vitals & { ml?: unknown }
}
type WsAlert = { type: 'alert'; alert: Record<string, unknown> }
type WsTrend = { type: 'trend'; point: { t: number; risk: number; temp: number; heart: number } }
type WsEvent = WsVitals | WsAlert | WsTrend | { type: 'hello' }

let liveStarted = false
let socket: WebSocket | null = null

/**
 * Connect the console to live backend telemetry. Safe to call from multiple
 * mount points — a module guard ensures a single hydration + socket.
 */
export function startLiveSync() {
  if (liveStarted) return
  liveStarted = true

  api
    .get<{ animals: ApiAnimal[] }>('/animals?take=500')
    .then(async ({ animals }) => {
      if (!animals?.length) throw new Error('empty herd')
      useHerd.setState({ animals: animals.map(mapAnimal) })

      // initial alerts
      try {
        const { alerts } = await api.get<{ alerts: Array<Record<string, unknown>> }>('/alerts?take=60')
        useHerd.setState({ alerts: alerts.map(mapAlert) })
      } catch {
        /* keep seeded alerts */
      }

      connectSocket()
    })
    .catch(() => {
      // No session or API down → fall back to the offline simulation.
      liveStarted = false
      startSimulation()
    })
}

function mapAlert(a: Record<string, unknown>): Alert {
  return {
    id: String(a.id),
    animalId: String(a.animalId ?? ''),
    kind: (a.kind as Alert['kind']) ?? 'fmd_risk',
    title: String(a.title ?? 'Alert'),
    body: String(a.body ?? ''),
    ts: a.createdAt ? new Date(a.createdAt as string).getTime() : Date.now(),
    read: Boolean(a.read),
    severity: (a.severity as Alert['severity']) ?? 'info',
  }
}

function connectSocket() {
  socket = openLiveSocket()
  if (!socket) return

  socket.onmessage = (ev) => {
    let msg: WsEvent
    try {
      msg = JSON.parse(ev.data as string)
    } catch {
      return
    }
    if (msg.type === 'vitals') applyVitals(msg)
    else if (msg.type === 'alert') applyAlert(msg)
    else if (msg.type === 'trend') applyTrend(msg)
  }

  // Auto-reconnect after a drop.
  socket.onclose = () => {
    socket = null
    setTimeout(() => {
      if (liveStarted) connectSocket()
    }, 2500)
  }
}

function applyVitals(msg: WsVitals) {
  useHerd.setState((s) => ({
    animals: s.animals.map((a) => {
      if (a.id !== msg.animalId) return a
      const vitals = msg.vitals as Vitals
      return {
        ...a,
        vitals,
        risk: msg.risk,
        band: msg.band,
        history: [...a.history.slice(-(HISTORY_LEN - 1)), vitals],
        riskHistory: [...a.riskHistory.slice(-(HISTORY_LEN - 1)), msg.risk],
      }
    }),
  }))
}

function applyAlert(msg: WsAlert) {
  const alert = mapAlert(msg.alert)
  useHerd.setState((s) => ({ alerts: [alert, ...s.alerts].slice(0, 60) }))
}

function applyTrend(msg: WsTrend) {
  useHerd.setState((s) => {
    const rumination = s.animals.length
      ? +(s.animals.reduce((sum, a) => sum + a.vitals.rumination, 0) / s.animals.length).toFixed(2)
      : 0
    return {
      herdTrend: [
        ...s.herdTrend.slice(-59),
        { t: msg.point.t, temp: msg.point.temp, heart: msg.point.heart, risk: msg.point.risk, rumination },
      ],
    }
  })
}

/** Tear down the live connection (e.g. on logout). */
export function stopLiveSync() {
  liveStarted = false
  if (socket) {
    socket.onclose = null
    socket.close()
    socket = null
  }
}
