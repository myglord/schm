import { useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { Plus } from 'lucide-react'
import Reveal from '@/components/common/Reveal'
import SectionHead from '@/components/common/SectionHead'
import { cx } from '@/lib/utils'

const FAQS = [
  {
    q: 'Does SCHM diagnose Foot-and-Mouth Disease?',
    a: 'No — and that distinction matters. SCHM is an early-warning system. It detects the physiological prodrome that precedes FMD and other febrile diseases, then routes a flagged animal to a veterinarian for confirmation. The clinical diagnosis always stays with the vet.',
  },
  {
    q: 'Will it work on a farm with poor connectivity?',
    a: 'Yes. The on-farm gateway runs the models at the edge and buffers data locally, syncing over 2G, LoRaWAN or intermittent Wi-Fi. Alerts still fire even when the cloud link is down.',
  },
  {
    q: 'How disruptive is installing the sensors?',
    a: 'The core kit is a lightweight ear tag and a collar band, fitted in under two minutes per animal with no sedation. The barn sensors and gateway are a one-time mount.',
  },
  {
    q: 'Who owns the herd data?',
    a: 'You do. Your farm data is yours to export or delete at any time. Aggregated, anonymised signals may improve the shared models only if you opt in.',
  },
  {
    q: 'Is it approved for government surveillance programmes?',
    a: 'SCHM is built to slot into district-level surveillance, with one-tap officer reports and an API for state animal-husbandry dashboards. We are actively running trials with partner departments.',
  },
]

export default function FAQ() {
  const [open, setOpen] = useState(0)
  return (
    <section className="relative py-28">
      <div className="shell grid gap-14 lg:grid-cols-[0.8fr_1.2fr]">
        <SectionHead
          index="10"
          eyebrow="Questions"
          title={
            <>
              The things farmers <br />
              <span className="text-signal-grad">ask us first.</span>
            </>
          }
          intro="Still unsure? Book a demo and we'll walk your barn through it."
        />
        <div>
          {FAQS.map((f, i) => {
            const isOpen = open === i
            return (
              <Reveal key={f.q} delay={i * 0.05}>
                <div className="border-b border-line">
                  <button
                    onClick={() => setOpen(isOpen ? -1 : i)}
                    className="flex w-full items-center justify-between gap-4 py-5 text-left"
                  >
                    <span
                      className={cx(
                        'font-display text-lg transition-colors',
                        isOpen ? 'text-bone' : 'text-bone/70',
                      )}
                    >
                      {f.q}
                    </span>
                    <motion.span
                      animate={{ rotate: isOpen ? 45 : 0 }}
                      className={cx(
                        'grid h-8 w-8 shrink-0 place-items-center rounded-full border',
                        isOpen ? 'border-signal/50 text-signal' : 'border-line text-muted',
                      )}
                    >
                      <Plus className="h-4 w-4" />
                    </motion.span>
                  </button>
                  <AnimatePresence initial={false}>
                    {isOpen && (
                      <motion.div
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: 'auto', opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                        transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
                        className="overflow-hidden"
                      >
                        <p className="max-w-xl pb-6 text-sm leading-relaxed text-muted">
                          {f.a}
                        </p>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              </Reveal>
            )
          })}
        </div>
      </div>
    </section>
  )
}
