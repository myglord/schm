import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { AnimatePresence, motion } from 'framer-motion'
import { X, ArrowUpRight, Thermometer, HeartPulse, Activity, Wind } from 'lucide-react'
import FarmScene from '@/components/twin/FarmScene'
import { useHerd, startSimulation } from '@/store/herd'
import { cx } from '@/lib/utils'

const BAND = {
  healthy: { text: 'text-vital', bg: 'bg-vital/10', dot: '#26E0A6', label: 'Healthy' },
  watch: { text: 'text-amber', bg: 'bg-amber/10', dot: '#FFB454', label: 'Watch' },
  high: { text: 'text-alert', bg: 'bg-alert/10', dot: '#FF5C4E', label: 'High risk' },
} as const

export default function Twin() {
  const animals = useHerd((s) => s.animals)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const selected = animals.find((a) => a.id === selectedId) ?? null

  useEffect(() => {
    startSimulation()
  }, [])

  const counts = {
    healthy: animals.filter((a) => a.band === 'healthy').length,
    watch: animals.filter((a) => a.band === 'watch').length,
    high: animals.filter((a) => a.band === 'high').length,
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="eyebrow mb-2">Digital twin</p>
          <h1 className="font-display text-2xl font-semibold text-bone">
            Green Valley Dairy — live
          </h1>
        </div>
        <div className="flex gap-2 font-mono text-[11px]">
          {(['healthy', 'watch', 'high'] as const).map((b) => (
            <span
              key={b}
              className="flex items-center gap-1.5 rounded-full border border-line px-3 py-1.5 text-muted"
            >
              <span className="h-2 w-2 rounded-full" style={{ background: BAND[b].dot }} />
              {counts[b]} {BAND[b].label.toLowerCase()}
            </span>
          ))}
        </div>
      </div>

      <div className="relative overflow-hidden rounded-3xl border border-line" style={{ height: '68vh' }}>
        <FarmScene onSelect={(id) => setSelectedId(id || null)} selectedId={selectedId} />

        {/* hint */}
        <div className="pointer-events-none absolute left-4 top-4 rounded-xl border border-line bg-ink/70 px-3 py-2 font-mono text-[10px] text-muted backdrop-blur">
          drag to orbit · scroll to zoom · click an animal
        </div>

        {/* selected animal panel */}
        <AnimatePresence>
          {selected && (
            <motion.aside
              initial={{ x: 340, opacity: 0 }}
              animate={{ x: 0, opacity: 1 }}
              exit={{ x: 340, opacity: 0 }}
              transition={{ type: 'spring', stiffness: 320, damping: 32 }}
              className="glass absolute right-4 top-4 w-80 rounded-2xl p-5"
            >
              <div className="flex items-start justify-between">
                <div>
                  <h2 className="font-display text-xl font-semibold text-bone">
                    {selected.name}
                  </h2>
                  <p className="font-mono text-[11px] text-muted">
                    {selected.id} · {selected.barn}
                  </p>
                </div>
                <button
                  onClick={() => setSelectedId(null)}
                  className="grid h-8 w-8 place-items-center rounded-lg border border-line text-muted hover:text-bone"
                  aria-label="Close"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className={cx('mt-4 flex items-center justify-between rounded-xl p-3', BAND[selected.band].bg)}>
                <span className="font-mono text-[10px] uppercase tracking-wide text-muted">
                  FMD risk
                </span>
                <span className={cx('font-display text-2xl font-semibold', BAND[selected.band].text)}>
                  {selected.risk}
                </span>
              </div>

              <div className="mt-4 grid grid-cols-2 gap-2">
                <Vital icon={Thermometer} label="Temp" value={`${selected.vitals.temp}°C`} />
                <Vital icon={HeartPulse} label="Heart" value={`${selected.vitals.heart} bpm`} />
                <Vital icon={Wind} label="Resp" value={`${selected.vitals.resp}/min`} />
                <Vital icon={Activity} label="Rumination" value={`${selected.vitals.rumination}m`} />
              </div>

              <div className="mt-3 space-y-1.5 border-t border-line pt-3 font-mono text-[11px] text-muted">
                <Row k="Activity" v={`${selected.vitals.activity}/100`} />
                <Row k="GPS" v={`${selected.pos.x.toFixed(0)}m, ${selected.pos.z.toFixed(0)}m`} />
                <Row k="Battery" v={`${selected.vitals.battery}%`} />
                <Row k="Vaccinated" v={selected.vaccinated} />
              </div>

              <Link
                to={`/dashboard/animals/${selected.id}`}
                className="btn-ghost mt-4 w-full text-sm"
              >
                Full history
                <ArrowUpRight className="h-4 w-4" />
              </Link>
            </motion.aside>
          )}
        </AnimatePresence>
      </div>
    </div>
  )
}

function Vital({
  icon: Icon,
  label,
  value,
}: {
  icon: typeof Thermometer
  label: string
  value: string
}) {
  return (
    <div className="rounded-xl border border-line bg-white/[0.02] p-3">
      <Icon className="h-3.5 w-3.5 text-signal" />
      <p className="mt-1.5 font-display text-base font-semibold text-bone">{value}</p>
      <p className="font-mono text-[9px] uppercase tracking-wide text-muted">{label}</p>
    </div>
  )
}

function Row({ k, v }: { k: string; v: string }) {
  return (
    <div className="flex justify-between">
      <span>{k}</span>
      <span className="text-bone">{v}</span>
    </div>
  )
}
