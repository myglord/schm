import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Search } from 'lucide-react'
import { useHerd } from '@/store/herd'
import { BAND_META, BANDS, type RiskBand } from '@/lib/telemetry'
import { cx } from '@/lib/utils'

// Worst first: the reason to open this page is almost always to find the
// animals that need attention, not to browse the healthy ones.
const FILTERS: Array<{ id: RiskBand | 'all'; label: string }> = [
  { id: 'all', label: 'All' },
  ...[...BANDS].reverse().map((b) => ({ id: b, label: BAND_META[b].label })),
]

export default function Animals() {
  const animals = useHerd((s) => s.animals)
  const [q, setQ] = useState('')
  const [band, setBand] = useState<RiskBand | 'all'>('all')

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase()
    return animals
      .filter((a) => band === 'all' || a.band === band)
      .filter(
        (a) =>
          !needle ||
          a.name.toLowerCase().includes(needle) ||
          a.id.toLowerCase().includes(needle) ||
          a.barn.toLowerCase().includes(needle),
      )
      .sort((a, b) => b.risk - a.risk)
  }, [animals, q, band])

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="eyebrow mb-2">Herd registry</p>
          <h1 className="font-display text-2xl font-semibold text-bone">Animals</h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search name, tag, barn…"
              className="w-64 rounded-xl border border-line bg-white/[0.03] py-2.5 pl-9 pr-3 text-sm text-bone placeholder:text-muted/60 outline-none focus:border-signal/60"
            />
          </label>
          <div className="flex rounded-xl border border-line p-1">
            {FILTERS.map((f) => (
              <button
                key={f.id}
                onClick={() => setBand(f.id)}
                className={cx(
                  'rounded-lg px-3 py-1.5 text-xs transition-colors',
                  band === f.id ? 'bg-signal/15 text-bone' : 'text-muted hover:text-bone',
                )}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="glass overflow-hidden rounded-2xl">
        <div className="grid grid-cols-[1.5fr_1fr_1fr_1fr_1fr_0.7fr] gap-2 border-b border-line px-5 py-3 font-mono text-[10px] uppercase tracking-wide text-muted max-md:hidden">
          <span>Animal</span>
          <span>Barn</span>
          <span>Temp</span>
          <span>Heart</span>
          <span>Rumination</span>
          <span className="text-right">Risk</span>
        </div>
        <div className="max-h-[62vh] overflow-y-auto">
          {filtered.map((a) => (
            <Link
              key={a.id}
              to={`/dashboard/animals/${a.id}`}
              className="grid grid-cols-2 items-center gap-2 border-b border-line/50 px-5 py-3.5 text-sm transition-colors last:border-0 hover:bg-white/[0.03] md:grid-cols-[1.5fr_1fr_1fr_1fr_1fr_0.7fr]"
            >
              <span>
                <span className="font-medium text-bone">{a.name}</span>{' '}
                <span className="font-mono text-[10px] text-muted">{a.id}</span>
              </span>
              <span className="text-muted max-md:hidden">{a.barn}</span>
              <span className="tabular-nums text-muted max-md:hidden">
                {a.vitals.temp}°C
              </span>
              <span className="tabular-nums text-muted max-md:hidden">
                {a.vitals.heart} bpm
              </span>
              <span className="tabular-nums text-muted max-md:hidden">
                {a.vitals.rumination} min/hr
              </span>
              <span className="flex justify-end">
                <span
                  className={cx(
                    'rounded-full border px-2.5 py-1 font-mono text-[11px] tabular-nums',
                    BAND_META[a.band].bg,
                    BAND_META[a.band].text,
                    BAND_META[a.band].border,
                  )}
                >
                  {a.risk}
                </span>
              </span>
            </Link>
          ))}
          {filtered.length === 0 && (
            <p className="px-5 py-10 text-center text-sm text-muted">
              No animals match “{q}”. Clear the search to see the whole herd.
            </p>
          )}
        </div>
      </div>
      <p className="font-mono text-[11px] text-muted">
        {filtered.length} of {animals.length} animals · sorted by risk, live
      </p>
    </div>
  )
}
