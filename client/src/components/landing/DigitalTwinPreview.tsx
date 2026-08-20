import { Link } from 'react-router-dom'
import { motion } from 'framer-motion'
import { Boxes, ArrowUpRight } from 'lucide-react'
import Reveal from '@/components/common/Reveal'
import SectionHead from '@/components/common/SectionHead'
import { seeded } from '@/lib/utils'
import { BAND_META, BANDS, type RiskBand } from '@/lib/telemetry'

const rnd = seeded(42)
const HERD = Array.from({ length: 46 }, (_, i) => {
  const roll = rnd()
  const band: RiskBand = roll > 0.95 ? 'critical' : roll > 0.88 ? 'high' : roll > 0.76 ? 'moderate' : 'normal'
  return {
    id: i,
    x: 8 + rnd() * 84,
    y: 12 + rnd() * 74,
    band,
  }
})


export default function DigitalTwinPreview() {
  return (
    <section id="twin" className="relative py-28">
      <div className="shell">
        <div className="grid items-center gap-14 lg:grid-cols-[1.1fr_0.9fr]">
          <Reveal>
            <div className="glass grain relative aspect-[4/3] overflow-hidden rounded-3xl p-5">
              {/* field grid */}
              <div className="absolute inset-5 rounded-2xl border border-line bg-[linear-gradient(rgba(139,164,190,0.06)_1px,transparent_1px),linear-gradient(90deg,rgba(139,164,190,0.06)_1px,transparent_1px)] bg-[size:34px_34px]" />
              {/* barns */}
              <div className="absolute left-[8%] top-[12%] h-[26%] w-[24%] rounded-lg border border-signal/25 bg-signal/5 p-2">
                <span className="font-mono text-[9px] uppercase tracking-wide text-signal/70">
                  Barn A
                </span>
              </div>
              <div className="absolute bottom-[10%] right-[8%] h-[24%] w-[22%] rounded-lg border border-vital/25 bg-vital/5 p-2">
                <span className="font-mono text-[9px] uppercase tracking-wide text-vital/70">
                  Barn B
                </span>
              </div>
              <div className="absolute right-[10%] top-[10%] flex items-center gap-1 rounded-md border border-line bg-abyss/70 px-2 py-1">
                <span className="h-1.5 w-1.5 rounded-full bg-signal" />
                <span className="font-mono text-[9px] text-muted">Gateway</span>
              </div>

              {/* herd */}
              {HERD.map((c) => {
                const meta = BAND_META[c.band]
                const urgent = c.band === 'high' || c.band === 'critical'
                return (
                  <motion.button
                    key={c.id}
                    className="absolute -ml-1 -mt-1 h-2.5 w-2.5 rounded-full"
                    style={{
                      left: `${c.x}%`,
                      top: `${c.y}%`,
                      background: meta.hex,
                      boxShadow: urgent
                        ? `0 0 ${c.band === 'critical' ? 14 : 10}px 2px ${meta.hex}b3`
                        : c.band === 'moderate'
                          ? `0 0 8px 1px ${meta.hex}80`
                          : 'none',
                    }}
                    whileHover={{ scale: 2.4 }}
                    animate={urgent ? { scale: [1, 1.5, 1], opacity: [1, 0.6, 1] } : {}}
                    transition={
                      urgent
                        ? { duration: c.band === 'critical' ? 1 : 1.6, repeat: Infinity }
                        : { type: 'spring', stiffness: 300 }
                    }
                    aria-label={`Animal ${c.id}, ${meta.label} risk`}
                  />
                )
              })}

              {/* legend */}
              <div className="absolute bottom-4 left-4 flex gap-3 rounded-lg border border-line bg-abyss/80 px-3 py-2 backdrop-blur">
                {BANDS.map((b) => (
                  <span key={b} className="flex items-center gap-1.5 font-mono text-[9px] uppercase text-muted">
                    <span className="h-1.5 w-1.5 rounded-full" style={{ background: BAND_META[b].hex }} />
                    {BAND_META[b].label}
                  </span>
                ))}
              </div>
            </div>
          </Reveal>

          <div>
            <SectionHead
              index="05"
              eyebrow="Digital twin"
              title={
                <>
                  Walk your whole farm <span className="text-signal-grad">from a screen.</span>
                </>
              }
              intro="Every animal, barn, gateway and weather station becomes a live object you can click. Zoom from a herd-wide risk heatmap down to one cow's core temperature, then scrub its last 30 days — without leaving your desk."
            />
            <Reveal delay={0.1}>
              <ul className="mt-8 space-y-3">
                {[
                  'Health-colored herd map, updating every second',
                  'Click any cow for vitals, GPS trail and risk history',
                  'Auto-drawn isolation radius around flagged animals',
                ].map((t) => (
                  <li key={t} className="flex items-start gap-3 text-sm text-muted">
                    <Boxes className="mt-0.5 h-4 w-4 shrink-0 text-signal" />
                    {t}
                  </li>
                ))}
              </ul>
            </Reveal>
            <Reveal delay={0.15}>
              <Link to="/twin" className="btn-ghost group mt-8">
                Open the digital twin
                <ArrowUpRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
              </Link>
            </Reveal>
          </div>
        </div>
      </div>
    </section>
  )
}
