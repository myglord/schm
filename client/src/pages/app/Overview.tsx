import { Link } from 'react-router-dom'
import {
  Area,
  AreaChart,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { Thermometer, HeartPulse, Activity, Siren, ArrowUpRight } from 'lucide-react'
import { useHerd } from '@/store/herd'
import { cx } from '@/lib/utils'
import { BAND_META, BANDS } from '@/lib/telemetry'



function fmtTime(t: number) {
  return new Date(t).toLocaleTimeString('en-IN', { minute: '2-digit', second: '2-digit' })
}

const tooltipStyle = {
  background: '#0E1826',
  border: '1px solid rgba(139,164,190,0.2)',
  borderRadius: 12,
  fontSize: 12,
  color: '#E9F1F4',
}

export default function Overview() {
  const animals = useHerd((s) => s.animals)
  const trend = useHerd((s) => s.herdTrend)
  const alerts = useHerd((s) => s.alerts)

  const counts = {
    normal: animals.filter((a) => a.band === 'normal').length,
    moderate: animals.filter((a) => a.band === 'moderate').length,
    high: animals.filter((a) => a.band === 'high').length,
    critical: animals.filter((a) => a.band === 'critical').length,
  }
  const latest = trend[trend.length - 1]
  const highRisk = [...animals].sort((a, b) => b.risk - a.risk).slice(0, 5)

  return (
    <div className="space-y-6">
      {/* header */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="eyebrow mb-2">Farm overview</p>
          <h1 className="font-display text-2xl font-semibold text-bone">
            {animals.length} animals under surveillance
          </h1>
        </div>
        <div className="flex flex-wrap gap-2 font-mono text-[11px]">
          {/* Worst band first — the number that decides what you do today. */}
          {[...BANDS].reverse().map((b) => (
            <span
              key={b}
              className={cx(
                'rounded-full border px-3 py-1.5',
                BAND_META[b].border,
                BAND_META[b].bg,
                BAND_META[b].text,
                counts[b] === 0 && 'opacity-45',
              )}
            >
              {counts[b]} {BAND_META[b].label.toLowerCase()}
            </span>
          ))}
        </div>
      </div>

      {/* stat tiles */}
      <div className="grid gap-4 sm:grid-cols-3">
        <Tile
          icon={Thermometer}
          label="Herd avg temp"
          value={latest ? `${latest.temp}°C` : '—'}
          data={trend}
          dataKey="temp"
          color="#34E7FF"
          domain={[38, 41]}
        />
        <Tile
          icon={HeartPulse}
          label="Herd avg heart rate"
          value={latest ? `${Math.round(latest.heart)} bpm` : '—'}
          data={trend}
          dataKey="heart"
          color="#26E0A6"
          domain={[55, 100]}
        />
        <Tile
          icon={Activity}
          label="Herd avg FMD risk"
          value={latest ? `${Math.round(latest.risk)} / 100` : '—'}
          data={trend}
          dataKey="risk"
          color="#FFB454"
          domain={[0, 100]}
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-[1.5fr_1fr]">
        {/* big rumination chart */}
        <section className="glass rounded-2xl p-5">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-sm font-medium text-bone">Herd rumination — live</h2>
            <span className="font-mono text-[10px] text-muted">min/hr · 1 Hz feed</span>
          </div>
          <div className="h-56">
            <ResponsiveContainer>
              <AreaChart data={trend} margin={{ top: 4, right: 4, bottom: 0, left: -18 }}>
                <defs>
                  <linearGradient id="rum" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0" stopColor="#34E7FF" stopOpacity={0.3} />
                    <stop offset="1" stopColor="#34E7FF" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <XAxis
                  dataKey="t"
                  tickFormatter={fmtTime}
                  tick={{ fill: '#7C8C9E', fontSize: 10, fontFamily: 'JetBrains Mono' }}
                  axisLine={false}
                  tickLine={false}
                  minTickGap={60}
                />
                <YAxis
                  domain={[10, 45]}
                  tick={{ fill: '#7C8C9E', fontSize: 10, fontFamily: 'JetBrains Mono' }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  contentStyle={tooltipStyle}
                  labelFormatter={(t) => fmtTime(t as number)}
                />
                <Area
                  type="monotone"
                  dataKey="rumination"
                  stroke="#34E7FF"
                  strokeWidth={2}
                  fill="url(#rum)"
                  isAnimationActive={false}
                  dot={false}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </section>

        {/* attention list */}
        <section className="glass flex flex-col rounded-2xl p-5">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-medium text-bone">Needs attention</h2>
            <Link
              to="/dashboard/animals"
              className="flex items-center gap-1 text-xs text-signal hover:underline"
            >
              All animals <ArrowUpRight className="h-3 w-3" />
            </Link>
          </div>
          <div className="flex-1 space-y-2">
            {highRisk.map((a) => (
              <Link
                key={a.id}
                to={`/dashboard/animals/${a.id}`}
                className="flex items-center justify-between rounded-xl border border-line bg-white/[0.02] px-3.5 py-3 transition-colors hover:bg-white/[0.05]"
              >
                <div>
                  <p className="text-sm font-medium text-bone">
                    {a.name}{' '}
                    <span className="font-mono text-[10px] text-muted">{a.id}</span>
                  </p>
                  <p className="font-mono text-[10px] text-muted">
                    {a.barn} · {a.vitals.temp}°C · rum {a.vitals.rumination}m
                  </p>
                </div>
                <span
                  className={cx(
                    'font-display text-xl font-semibold tabular-nums',
                    BAND_META[a.band].text,
                  )}
                >
                  {a.risk}
                </span>
              </Link>
            ))}
          </div>
        </section>
      </div>

      {/* recent alerts strip */}
      <section className="glass rounded-2xl p-5">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="flex items-center gap-2 text-sm font-medium text-bone">
            <Siren className="h-4 w-4 text-alert" /> Latest alerts
          </h2>
          <Link to="/dashboard/alerts" className="text-xs text-signal hover:underline">
            Alert centre →
          </Link>
        </div>
        <div className="grid gap-2 md:grid-cols-3">
          {alerts.slice(0, 3).map((al) => (
            <div key={al.id} className="rounded-xl border border-line bg-white/[0.02] p-3.5">
              <p className="text-sm font-medium text-bone">{al.title}</p>
              <p className="mt-1 line-clamp-2 text-xs text-muted">{al.body}</p>
            </div>
          ))}
        </div>
      </section>
    </div>
  )
}

function Tile({
  icon: Icon,
  label,
  value,
  data,
  dataKey,
  color,
  domain,
}: {
  icon: typeof Thermometer
  label: string
  value: string
  data: Array<Record<string, number>>
  dataKey: string
  color: string
  domain: [number, number]
}) {
  return (
    <div className="glass rounded-2xl p-5">
      <div className="flex items-center justify-between">
        <span className="font-mono text-[10px] uppercase tracking-[0.18em] text-muted">
          {label}
        </span>
        <Icon className="h-4 w-4" style={{ color }} />
      </div>
      <p className="mt-2 font-display text-3xl font-semibold tabular-nums text-bone">
        {value}
      </p>
      <div className="mt-2 h-12">
        <ResponsiveContainer>
          <LineChart data={data}>
            <YAxis domain={domain} hide />
            <Line
              type="monotone"
              dataKey={dataKey}
              stroke={color}
              strokeWidth={1.8}
              dot={false}
              isAnimationActive={false}
            />
          </LineChart>
        </ResponsiveContainer>
      </div>
    </div>
  )
}
