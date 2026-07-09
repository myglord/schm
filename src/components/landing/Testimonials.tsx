import { motion } from 'framer-motion'
import Reveal from '@/components/common/Reveal'
import SectionHead from '@/components/common/SectionHead'

const QUOTES = [
  {
    q: 'SCHM flagged a cow six days before our vet could see anything. We isolated her that afternoon. The outbreak stopped at one animal.',
    name: 'Rajwinder Kaur',
    role: 'Owner · Green Valley Dairy, Punjab',
    tone: 'signal',
  },
  {
    q: 'I cover 40 villages. The risk timeline tells me which barn to drive to first. It has changed how our district does surveillance.',
    name: 'Dr. Anand Rao',
    role: 'District Veterinary Officer, Karnataka',
    tone: 'vital',
  },
  {
    q: 'The rumination and fever signature they model matches the FMD prodrome we see in the field. This is real epidemiology, not a gadget.',
    name: 'Dr. Meera Iyer',
    role: 'Livestock Researcher, ICAR',
    tone: 'signal',
  },
]

export default function Testimonials() {
  return (
    <section className="relative py-28">
      <div className="shell">
        <SectionHead
          index="09"
          eyebrow="From the field"
          title={
            <>
              Trusted where the herds{' '}
              <span className="text-signal-grad">actually are.</span>
            </>
          }
        />
        <div className="mt-14 grid gap-5 md:grid-cols-3">
          {QUOTES.map((t, i) => (
            <Reveal key={t.name} delay={i * 0.1}>
              <motion.figure
                whileHover={{ y: -5 }}
                className="glass grain flex h-full flex-col rounded-3xl p-7"
              >
                <span
                  className={
                    'font-display text-5xl leading-none ' +
                    (t.tone === 'vital' ? 'text-vital/40' : 'text-signal/40')
                  }
                >
                  “
                </span>
                <blockquote className="mt-2 flex-1 text-[15px] leading-relaxed text-bone/90">
                  {t.q}
                </blockquote>
                <figcaption className="mt-6 border-t border-line pt-4">
                  <p className="text-sm font-medium text-bone">{t.name}</p>
                  <p className="mt-0.5 font-mono text-[11px] text-muted">
                    {t.role}
                  </p>
                </figcaption>
              </motion.figure>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  )
}
