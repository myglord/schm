import { motion } from 'framer-motion'
import Reveal from '@/components/common/Reveal'
import SectionHead from '@/components/common/SectionHead'
import VitalWave from '@/components/viz/VitalWave'

const FACTS = [
  { v: '₹23,000 cr', l: 'lost to FMD across Indian livestock every year' },
  { v: '2–14 days', l: 'the virus sheds before the first visible blister' },
  { v: '100%', l: 'herd infection rate once one animal is symptomatic' },
  { v: '↓40%', l: 'milk yield in survivors, often permanently' },
]

export default function DiseaseChallenge() {
  return (
    <section className="relative overflow-hidden py-28">
      {/* the wave turns alert-red here — the herd is under threat */}
      <div className="pointer-events-none absolute inset-x-0 top-1/2 -translate-y-1/2 opacity-40">
        <VitalWave tone="alert" intensity={0.85} height={220} strokeWidth={2.4} />
      </div>
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(80%_60%_at_50%_50%,rgba(255,92,78,0.10),transparent_60%)]" />

      <div className="shell relative">
        <SectionHead
          index="01"
          eyebrow="The challenge"
          title={
            <>
              By the time you can <span className="text-alert">see it</span>,
              the barn is already lost.
            </>
          }
          intro="Foot-and-Mouth Disease is the most contagious livestock disease on earth. It travels on wind, boots and feed for up to two weeks before a single lesion appears — so a visual inspection always arrives too late."
        />

        <div className="mt-16 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {FACTS.map((f, i) => (
            <Reveal key={f.l} delay={i * 0.08}>
              <motion.div
                whileHover={{ y: -4 }}
                className="glass grain relative h-full overflow-hidden rounded-2xl p-6"
              >
                <div className="absolute right-3 top-3 h-1.5 w-1.5 rounded-full bg-alert/70 shadow-[0_0_12px_2px_rgba(255,92,78,0.6)]" />
                <p className="font-display text-3xl font-semibold text-bone">
                  {f.v}
                </p>
                <p className="mt-3 text-sm leading-snug text-muted">{f.l}</p>
              </motion.div>
            </Reveal>
          ))}
        </div>

        <Reveal delay={0.1}>
          <p className="mx-auto mt-16 max-w-2xl text-center font-display text-xl leading-snug text-bone/90">
            The window to contain an outbreak isn't measured in weeks.
            <span className="text-alert"> It's measured in the hours</span> before
            anyone notices anything is wrong.
          </p>
        </Reveal>
      </div>
    </section>
  )
}
