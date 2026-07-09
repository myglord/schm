import { Link } from 'react-router-dom'
import { motion, useScroll, useTransform } from 'framer-motion'
import { useRef } from 'react'
import { ArrowUpRight, Play, ShieldCheck } from 'lucide-react'
import SensorMesh from '@/components/viz/SensorMesh'
import HoloCow from '@/components/viz/HoloCow'
import VitalWave from '@/components/viz/VitalWave'
import Magnetic from '@/components/common/Magnetic'

const ease = [0.16, 1, 0.3, 1] as const

const stat = (v: string, l: string) => ({ v, l })
const STATS = [
  stat('−6 days', 'earlier than visible signs'),
  stat('97.4%', 'detection recall in trials'),
  stat('11 sensors', 'fused per animal'),
]

export default function Hero() {
  const ref = useRef<HTMLDivElement>(null)
  const { scrollYProgress } = useScroll({
    target: ref,
    offset: ['start start', 'end start'],
  })
  const yCow = useTransform(scrollYProgress, [0, 1], [0, -80])
  const yCopy = useTransform(scrollYProgress, [0, 1], [0, 60])
  // the Higgsfield drone plate slowly evolves as you scroll into the page
  const bgScale = useTransform(scrollYProgress, [0, 1], [1.05, 1.22])
  const bgOpacity = useTransform(scrollYProgress, [0, 0.9], [0.5, 0])

  return (
    <section
      ref={ref}
      className="grain relative min-h-[100svh] overflow-hidden pt-32 md:pt-40"
    >
      {/* ambient layers — Higgsfield drone plate, then the live sensor mesh */}
      <motion.video
        style={{ scale: bgScale, opacity: bgOpacity }}
        className="absolute inset-0 h-full w-full object-cover"
        autoPlay
        muted
        loop
        playsInline
        poster="/media/holo-cow.webp"
      >
        <source src="/media/hero-drone.mp4" type="video/mp4" />
      </motion.video>
      <div className="pointer-events-none absolute inset-0 bg-ink/55" />
      <SensorMesh className="absolute inset-0 h-full w-full opacity-70" />
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(120%_80%_at_80%_-10%,rgba(52,231,255,0.18),transparent_55%)]" />
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(90%_60%_at_10%_110%,rgba(38,224,166,0.12),transparent_55%)]" />
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-40 bg-gradient-to-t from-ink to-transparent" />

      <div className="shell relative grid items-center gap-10 lg:grid-cols-[1.05fr_0.95fr]">
        {/* copy */}
        <motion.div style={{ y: yCopy }} className="relative z-10">
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.7, ease, delay: 0.15 }}
            className="mb-6 inline-flex items-center gap-2 rounded-full border border-line bg-white/[0.03] px-3 py-1.5"
          >
            <ShieldCheck className="h-3.5 w-3.5 text-vital" />
            <span className="font-mono text-[11px] uppercase tracking-[0.18em] text-muted">
              Preclinical FMD surveillance
            </span>
          </motion.div>

          <h1 className="font-display text-[clamp(2.6rem,6vw,4.6rem)] font-semibold leading-[0.95] text-bone">
            <Line delay={0.2}>Catch the outbreak</Line>
            <Line delay={0.32}>
              <span className="text-signal-grad">before the herd</span>
            </Line>
            <Line delay={0.44}>shows a symptom.</Line>
          </h1>

          <motion.p
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.8, delay: 0.7 }}
            className="mt-6 max-w-md text-[15px] leading-relaxed text-muted"
          >
            SCHM fuses eleven body-and-barn sensors per animal into a living
            digital twin, and its edge AI flags Foot-and-Mouth Disease days
            before the first lesion — while there's still time to isolate.
          </motion.p>

          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.7, delay: 0.85, ease }}
            className="mt-8 flex flex-wrap items-center gap-3"
          >
            <Magnetic>
              <Link to="/dashboard" className="btn-primary group">
                Explore the platform
                <ArrowUpRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
              </Link>
            </Magnetic>
            <Link to="/demo" className="btn-ghost">
              Request demo
            </Link>
            <button className="group flex items-center gap-2.5 px-2 text-sm text-bone">
              <span className="grid h-10 w-10 place-items-center rounded-full border border-line transition-colors group-hover:border-signal/60">
                <Play className="h-3.5 w-3.5 fill-current text-signal" />
              </span>
              Watch film
            </button>
          </motion.div>

          {/* stat row */}
          <motion.dl
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.9, delay: 1 }}
            className="mt-12 grid max-w-lg grid-cols-3 gap-6 border-t border-line pt-6"
          >
            {STATS.map((s) => (
              <div key={s.l}>
                <dt className="font-display text-2xl font-semibold text-bone">
                  {s.v}
                </dt>
                <dd className="mt-1 text-[12px] leading-tight text-muted">
                  {s.l}
                </dd>
              </div>
            ))}
          </motion.dl>
        </motion.div>

        {/* holographic twin */}
        <motion.div
          style={{ y: yCow }}
          initial={{ opacity: 0, scale: 0.92 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 1.1, delay: 0.4, ease }}
          className="relative z-0 mx-auto w-full max-w-[520px]"
        >
          <div className="relative animate-drift">
            <HoloCow className="aspect-[4/3] w-full" />
            {/* floating vitals chips */}
            <FloatChip className="left-2 top-6" label="TEMP" value="38.6°C" tone="text-signal" />
            <FloatChip className="right-0 top-24" label="HEART" value="62 bpm" tone="text-vital" />
            <FloatChip
              className="bottom-10 left-8"
              label="FMD RISK"
              value="LOW · 12"
              tone="text-vital"
            />
          </div>
          <div className="glass mt-4 flex items-center gap-3 rounded-2xl px-4 py-3">
            <span className="h-2 w-2 animate-pulse rounded-full bg-signal" />
            <span className="font-mono text-[11px] text-muted">
              Cow #A-2214 · streaming @ 1s
            </span>
            <VitalWave tone="signal" intensity={0.2} height={30} className="flex-1" />
          </div>
        </motion.div>
      </div>

      {/* baseline signature wave */}
      <div className="pointer-events-none absolute inset-x-0 bottom-0">
        <VitalWave tone="signal" intensity={0.28} height={90} className="opacity-60" />
      </div>
    </section>
  )
}

function Line({ children, delay }: { children: React.ReactNode; delay: number }) {
  return (
    <span className="block overflow-hidden">
      <motion.span
        initial={{ y: '110%' }}
        animate={{ y: 0 }}
        transition={{ duration: 0.9, ease, delay }}
        className="block"
      >
        {children}
      </motion.span>
    </span>
  )
}

function FloatChip({
  className,
  label,
  value,
  tone,
}: {
  className: string
  label: string
  value: string
  tone: string
}) {
  return (
    <motion.div
      initial={{ opacity: 0, scale: 0.8 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ delay: 1.1, duration: 0.6 }}
      className={`glass absolute z-10 rounded-xl px-3 py-2 ${className}`}
    >
      <p className="font-mono text-[9px] uppercase tracking-[0.2em] text-muted">
        {label}
      </p>
      <p className={`font-display text-sm font-semibold ${tone}`}>{value}</p>
    </motion.div>
  )
}
