import { useEffect, useRef, useState } from 'react'
import { motion } from 'framer-motion'
import { Link } from 'react-router-dom'
import { ArrowUpRight, TrendingUp, TrendingDown } from 'lucide-react'
import Reveal from '@/components/common/Reveal'
import SectionHead from '@/components/common/SectionHead'
import { sampleVitals, riskScore } from '@/lib/telemetry'

function LiveSpark({ color = '#34E7FF' }: { color?: string }) {
  const [pts, setPts] = useState<number[]>(() =>
    Array.from({ length: 40 }, () => 40 + Math.random() * 20),
  )
  useEffect(() => {
    const id = setInterval(() => {
      setPts((p) => {
        const next = Math.max(
          12,
          Math.min(78, p[p.length - 1] + (Math.random() - 0.5) * 18),
        )
        return [...p.slice(1), next]
      })
    }, 900)
    return () => clearInterval(id)
  }, [])
  const w = 100
  const h = 40
  const d = pts
    .map((v, i) => `${i === 0 ? 'M' : 'L'}${(i / (pts.length - 1)) * w},${h - (v / 90) * h}`)
    .join(' ')
  return (
    <svg viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" className="h-10 w-full">
      <path d={d} fill="none" stroke={color} strokeWidth="1.6" vectorEffect="non-scaling-stroke" />
    </svg>
  )
}

function useLiveVitals() {
  const [v, setV] = useState(() => sampleVitals(Date.now()))
  const stress = useRef(0.14)
  useEffect(() => {
    const id = setInterval(() => {
      stress.current = Math.max(0.05, Math.min(0.35, stress.current + (Math.random() - 0.5) * 0.06))
      setV(sampleVitals(Date.now(), stress.current))
    }, 1000)
    return () => clearInterval(id)
  }, [])
  return v
}

export default function DashboardPreview() {
  const v = useLiveVitals()
  const risk = riskScore(v)
  const tiles = [
    { k: 'Core temp', val: `${v.temp}°C`, up: v.temp > 39, color: '#34E7FF' },
    { k: 'Heart rate', val: `${v.heart} bpm`, up: v.heart > 72, color: '#26E0A6' },
    { k: 'Respiration', val: `${v.resp}/min`, up: v.resp > 32, color: '#34E7FF' },
    { k: 'Rumination', val: `${v.rumination} min`, up: v.rumination > 30, color: '#26E0A6' },
  ]

  return (
    <section className="relative py-28">
      <div className="shell">
        <SectionHead
          index="06"
          eyebrow="Live console"
          align="center"
          title={
            <>
              A control room for a{' '}
              <span className="text-signal-grad">living herd.</span>
            </>
          }
          intro="Every number below is updating right now, exactly as it would on the farm console — no refresh, no polling a spreadsheet."
        />

        <Reveal delay={0.1}>
          <motion.div
            initial={{ opacity: 0, y: 30, rotateX: 8 }}
            whileInView={{ opacity: 1, y: 0, rotateX: 0 }}
            viewport={{ once: true }}
            transition={{ duration: 1, ease: [0.16, 1, 0.3, 1] }}
            style={{ perspective: 1200 }}
            className="glass grain mx-auto mt-14 max-w-4xl overflow-hidden rounded-3xl p-1.5"
          >
            {/* window chrome */}
            <div className="flex items-center gap-2 px-4 py-3">
              <span className="h-3 w-3 rounded-full bg-alert/70" />
              <span className="h-3 w-3 rounded-full bg-amber/70" />
              <span className="h-3 w-3 rounded-full bg-vital/70" />
              <span className="ml-3 font-mono text-[11px] text-muted">
                console.schm.in / farm / green-valley-dairy
              </span>
              <span className="ml-auto flex items-center gap-1.5 font-mono text-[11px] text-vital">
                <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-vital" /> LIVE
              </span>
            </div>

            <div className="grid gap-3 rounded-2xl bg-ink/60 p-3 md:grid-cols-[1.4fr_1fr]">
              {/* left: tiles + risk */}
              <div className="grid gap-3">
                <div className="grid grid-cols-2 gap-3">
                  {tiles.map((t) => (
                    <div key={t.k} className="rounded-xl border border-line bg-abyss/60 p-4">
                      <div className="flex items-center justify-between">
                        <span className="font-mono text-[10px] uppercase tracking-wide text-muted">
                          {t.k}
                        </span>
                        {t.up ? (
                          <TrendingUp className="h-3.5 w-3.5 text-amber" />
                        ) : (
                          <TrendingDown className="h-3.5 w-3.5 text-vital" />
                        )}
                      </div>
                      <p className="mt-2 font-display text-2xl font-semibold text-bone tabular-nums">
                        {t.val}
                      </p>
                      <LiveSpark color={t.color} />
                    </div>
                  ))}
                </div>
              </div>

              {/* right: risk gauge */}
              <div className="flex flex-col justify-between rounded-xl border border-line bg-abyss/60 p-4">
                <span className="font-mono text-[10px] uppercase tracking-wide text-muted">
                  Herd FMD risk index
                </span>
                <div className="my-2">
                  <p className="font-display text-5xl font-semibold tabular-nums text-bone">
                    {risk}
                    <span className="text-lg text-muted">/100</span>
                  </p>
                  <div className="mt-3 h-2 overflow-hidden rounded-full bg-white/5">
                    <motion.div
                      className="h-full rounded-full"
                      style={{
                        background:
                          risk > 68
                            ? '#FF5C4E'
                            : risk > 38
                              ? '#FFB454'
                              : '#26E0A6',
                      }}
                      animate={{ width: `${risk}%` }}
                      transition={{ type: 'spring', stiffness: 120, damping: 20 }}
                    />
                  </div>
                </div>
                <div className="space-y-1.5 font-mono text-[11px] text-muted">
                  <div className="flex justify-between">
                    <span>Humidity</span>
                    <span className="text-bone">{v.humidity}%</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Ammonia</span>
                    <span className="text-bone">{v.ammonia} ppm</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Signal</span>
                    <span className="text-bone">{v.signal}%</span>
                  </div>
                </div>
              </div>
            </div>
          </motion.div>
        </Reveal>

        <Reveal delay={0.15}>
          <div className="mt-8 text-center">
            <Link to="/dashboard" className="btn-primary group">
              Open the live dashboard
              <ArrowUpRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
            </Link>
          </div>
        </Reveal>
      </div>
    </section>
  )
}
