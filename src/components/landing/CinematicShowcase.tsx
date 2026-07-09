import { useRef } from 'react'
import { motion, useScroll, useTransform } from 'framer-motion'
import Reveal from '@/components/common/Reveal'

/**
 * Full-bleed breather between the analytical sections — the Higgsfield "real cow
 * dissolving into its digital twin" plate, with a parallax scale and a single
 * line that states the product thesis.
 */
export default function CinematicShowcase() {
  const ref = useRef<HTMLDivElement>(null)
  const { scrollYProgress } = useScroll({
    target: ref,
    offset: ['start end', 'end start'],
  })
  const scale = useTransform(scrollYProgress, [0, 1], [1.15, 1])
  const y = useTransform(scrollYProgress, [0, 1], ['-4%', '4%'])

  return (
    <section ref={ref} className="relative my-16 overflow-hidden">
      <div className="relative mx-auto h-[70vh] max-h-[640px] min-h-[420px] w-full max-w-[1600px] overflow-hidden rounded-[2rem] border border-line">
        <motion.img
          src="/media/holo-cow.webp"
          alt="A Holstein cow rendered half as living animal, half as a glowing cyan wireframe digital twin, inside a dark barn"
          style={{ scale, y }}
          className="absolute inset-0 h-full w-full object-cover"
          loading="lazy"
        />
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-ink via-ink/40 to-transparent" />
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-ink/70 to-transparent" />

        <div className="absolute inset-0 flex items-end">
          <div className="shell pb-12">
            <Reveal>
              <p className="eyebrow mb-4">One animal · two states</p>
              <h2 className="max-w-2xl font-display text-[clamp(1.8rem,4vw,3.2rem)] font-semibold leading-[1.02] text-bone">
                The cow your farmhand sees, and the one{' '}
                <span className="text-signal-grad">the model sees.</span>
              </h2>
              <p className="mt-4 max-w-lg text-[15px] leading-relaxed text-muted">
                SCHM keeps a live mathematical twin of every animal — every
                degree, beat and chew — so a change of state is caught in data
                long before it shows in the barn.
              </p>
            </Reveal>
          </div>
        </div>

        {/* corner telemetry chip */}
        <div className="glass absolute right-6 top-6 hidden rounded-xl px-4 py-3 md:block">
          <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-muted">
            Twin sync
          </p>
          <p className="font-display text-lg font-semibold text-vital">99.98%</p>
        </div>
      </div>
    </section>
  )
}
