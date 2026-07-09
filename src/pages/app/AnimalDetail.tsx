import { Link, useParams } from 'react-router-dom'
import {
  Area,
  AreaChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import {
  ArrowLeft,
  Thermometer,
  HeartPulse,
  Wind,
  Activity,
  MapPin,
  Syringe,
  Wifi,
  BatteryCharging,
} from 'lucide-react'
import { useHerd } from '@/store/herd'
import { cx } from '@/lib/utils'

const BAND_TONE = {
  healthy: { text: 'text-vital', ring: 'ring-vital/30', bg: 'bg-vital/10', label: 'Healthy' },
  watch: { text: 'text-amber', ring: 'ring-amber/30', bg: 'bg-amber/10', label: 'Watch' },
  high: { text: 'text-alert', ring: 'ring-alert/30', bg: 'bg-alert/10', label: 'High risk' },
} as const

const tooltipStyle = {
  background: '#0E1826',
  border: '1px solid rgba(139,164,190,0.2)',
  borderRadius: 12,
  fontSize: 12,
  color: '#E9F1F4',
}

export default function AnimalDetail() {
  const { id } = useParams()
  const animal = useHerd((s) => s.animals.find((a) => a.id === id))

  if (!animal) {
    return (
      <div className="py-20 text-center">
        <p className="text-muted">That animal isn’t in this herd.</p>
        <Link to="/dashboard/animals" className="mt-4 inline-block text-signal hover:underline">
          Back to animals
        </Link>
      </div>
    )
  }

  const tone = BAND_TONE[animal.band]
  const v = animal.vitals
  const series = animal.history.map((h, i) => ({
    i,
    temp: h.temp,
    heart: h.heart,
    resp: h.resp,
    rumination: h.rumination,
    risk: animal.riskHistory[i] ?? 0,
  }))

  const vitalCards = [
    { icon: Thermometer, label: 'Core temp', value: `${v.temp}°C`, color: '#34E7FF' },
    { icon: HeartPulse, label: 'Heart rate', value: `${v.heart} bpm`, color: '#26E0A6' },
    { icon: Wind, label: 'Respiration', value: `${v.resp}/min`, color: '#34E7FF' },
    { icon: Activity, label: 'Rumination', value: `${v.rumination} min/hr`, color: '#26E0A6' },
    { icon: Activity, label: 'Activity', value: `${v.activity}/100`, color: '#7DF0FF' },
    { icon: MapPin, label: 'Location', value: `${animal.barn}`, color: '#34E7FF' },
  ]

  return (
    <div className="space-y-6">
      <Link
        to="/dashboard/animals"
        className="inline-flex items-center gap-2 text-sm text-muted hover:text-bone"
      >
        <ArrowLeft className="h-4 w-4" /> All animals
      </Link>

      {/* header */}
      <div className="glass flex flex-wrap items-center justify-between gap-4 rounded-2xl p-6">
        <div className="flex items-center gap-4">
          <span
            className={cx(
              'grid h-14 w-14 place-items-center rounded-2xl font-display text-xl font-semibold ring-1',
              tone.bg,
              tone.text,
              tone.ring,
            )}
          >
            {animal.name.slice(0, 1)}
          </span>
          <div>
            <h1 className="font-display text-2xl font-semibold text-bone">
              {animal.name}{' '}
              <span className="font-mono text-sm text-muted">{animal.id}</span>
            </h1>
            <p className="text-sm text-muted">
              {animal.breed} · {Math.floor(animal.ageMonths / 12)}y {animal.ageMonths % 12}m ·{' '}
              {animal.barn}
            </p>
          </div>
        </div>
        <div className="text-right">
          <p className="font-mono text-[10px] uppercase tracking-wide text-muted">
            FMD risk index
          </p>
          <p className={cx('font-display text-5xl font-semibold tabular-nums', tone.text)}>
            {animal.risk}
          </p>
          <span className={cx('rounded-full px-3 py-1 font-mono text-[11px]', tone.bg, tone.text)}>
            {tone.label}
          </span>
        </div>
      </div>

      {/* vitals grid */}
      <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {vitalCards.map((c) => (
          <div key={c.label} className="glass rounded-2xl p-4">
            <c.icon className="h-4 w-4" style={{ color: c.color }} />
            <p className="mt-3 font-display text-lg font-semibold text-bone">{c.value}</p>
            <p className="font-mono text-[10px] uppercase tracking-wide text-muted">
              {c.label}
            </p>
          </div>
        ))}
      </div>

      {/* charts */}
      <div className="grid gap-4 lg:grid-cols-2">
        <Chart title="Core temperature" unit="°C" data={series} dataKey="temp" color="#34E7FF" domain={[38, 41.5]} />
        <Chart title="Risk score" unit="/100" data={series} dataKey="risk" color="#FFB454" domain={[0, 100]} />
        <Chart title="Heart rate" unit="bpm" data={series} dataKey="heart" color="#26E0A6" domain={[50, 105]} />
        <Chart title="Rumination" unit="min/hr" data={series} dataKey="rumination" color="#7DF0FF" domain={[8, 42]} />
      </div>

      {/* meta strip */}
      <div className="grid gap-3 sm:grid-cols-3">
        <Meta icon={Syringe} label="Last vaccinated" value={animal.vaccinated} />
        <Meta icon={Wifi} label="Signal strength" value={`${v.signal}%`} />
        <Meta icon={BatteryCharging} label="Tag battery" value={`${v.battery}%`} />
      </div>
    </div>
  )
}

function Chart({
  title,
  unit,
  data,
  dataKey,
  color,
  domain,
}: {
  title: string
  unit: string
  data: Array<Record<string, number>>
  dataKey: string
  color: string
  domain: [number, number]
}) {
  const gid = `g-${dataKey}`
  return (
    <section className="glass rounded-2xl p-5">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-sm font-medium text-bone">{title}</h2>
        <span className="font-mono text-[10px] text-muted">{unit} · last {data.length}s</span>
      </div>
      <div className="h-40">
        <ResponsiveContainer>
          <AreaChart data={data} margin={{ top: 4, right: 4, bottom: 0, left: -20 }}>
            <defs>
              <linearGradient id={gid} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stopColor={color} stopOpacity={0.28} />
                <stop offset="1" stopColor={color} stopOpacity={0} />
              </linearGradient>
            </defs>
            <XAxis dataKey="i" hide />
            <YAxis
              domain={domain}
              tick={{ fill: '#7C8C9E', fontSize: 10, fontFamily: 'JetBrains Mono' }}
              axisLine={false}
              tickLine={false}
            />
            <Tooltip contentStyle={tooltipStyle} labelFormatter={() => ''} />
            <Area
              type="monotone"
              dataKey={dataKey}
              stroke={color}
              strokeWidth={2}
              fill={`url(#${gid})`}
              isAnimationActive={false}
              dot={false}
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </section>
  )
}

function Meta({
  icon: Icon,
  label,
  value,
}: {
  icon: typeof Syringe
  label: string
  value: string
}) {
  return (
    <div className="glass flex items-center gap-3 rounded-2xl p-4">
      <span className="grid h-10 w-10 place-items-center rounded-xl bg-signal/10 text-signal ring-1 ring-signal/20">
        <Icon className="h-4 w-4" />
      </span>
      <div>
        <p className="font-mono text-[10px] uppercase tracking-wide text-muted">{label}</p>
        <p className="text-sm font-medium text-bone">{value}</p>
      </div>
    </div>
  )
}
