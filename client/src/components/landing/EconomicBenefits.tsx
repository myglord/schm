import { motion } from 'framer-motion'
import Reveal from '@/components/common/Reveal'
import SectionHead from '@/components/common/SectionHead'

const ROWS = [
  { label: 'Milk yield protected', schm: '+18%', without: '−40%' },
  { label: 'Animals lost per outbreak', schm: '0–2', without: 'whole barn' },
  { label: 'Days to containment', schm: 'same day', without: '2–3 weeks' },
  { label: 'Vet callouts', schm: 'targeted', without: 'reactive' },
]

export default function EconomicBenefits() {
  return (
    <section className="relative py-28">
      <div className="shell">
        <div className="grid items-center gap-14 lg:grid-cols-[0.95fr_1.05fr]">
          <div>
            <SectionHead
              index="07"
              eyebrow="Economic case"
              title={
                <>
                  A tag costs less than the milk one sick cow{' '}
                  <span className="text-signal-grad">stops giving.</span>
                </>
              }
              intro="FMD doesn't just kill animals — it quietly halves the yield of the ones that survive. Catching a single outbreak early pays for a whole herd's hardware, several times over."
            />
            <Reveal delay={0.1}>
              <div className="mt-8 flex items-baseline gap-4">
                <span className="font-display text-6xl font-semibold text-vital">
                  8.4×
                </span>
                <span className="max-w-[16ch] text-sm text-muted">
                  average first-year return for a 300-head dairy in field trials
                </span>
              </div>
            </Reveal>
          </div>

          <Reveal delay={0.15}>
            <div className="glass overflow-hidden rounded-3xl">
              <div className="grid grid-cols-[1.4fr_1fr_1fr] gap-2 border-b border-line px-6 py-4 font-mono text-[10px] uppercase tracking-wide text-muted">
                <span>Outcome</span>
                <span className="text-vital">With SCHM</span>
                <span className="text-alert">Unmonitored</span>
              </div>
              {ROWS.map((r, i) => (
                <motion.div
                  key={r.label}
                  initial={{ opacity: 0, x: 12 }}
                  whileInView={{ opacity: 1, x: 0 }}
                  viewport={{ once: true }}
                  transition={{ delay: i * 0.08 }}
                  className="grid grid-cols-[1.4fr_1fr_1fr] items-center gap-2 border-b border-line/60 px-6 py-4 text-sm last:border-0"
                >
                  <span className="text-muted">{r.label}</span>
                  <span className="font-medium text-vital">{r.schm}</span>
                  <span className="text-alert/90">{r.without}</span>
                </motion.div>
              ))}
            </div>
          </Reveal>
        </div>
      </div>
    </section>
  )
}
