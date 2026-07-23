import { motion } from 'framer-motion'
import { Radio, Cpu, Brain, BellRing } from 'lucide-react'
import Reveal from '@/components/common/Reveal'
import SectionHead from '@/components/common/SectionHead'

const STAGES = [
  {
    n: '01',
    icon: Radio,
    title: 'Sense',
    body: 'Ear-tag and collar biosensors sample core temperature, heart rate, respiration, rumination and motion every second — alongside barn humidity and ammonia.',
    tag: 'Edge · LoRaWAN',
  },
  {
    n: '02',
    icon: Cpu,
    title: 'Fuse at the edge',
    body: 'An on-farm gateway aligns every stream into one time-series per animal, denoises it, and mirrors it to the cloud digital twin — even on a 2G link.',
    tag: 'Gateway · MQTT',
  },
  {
    n: '03',
    icon: Brain,
    title: 'Predict',
    body: 'An LSTM watches each twin for the FMD prodrome — a fever-then-lethargy signature — while an Isolation Forest catches anything it has never seen before.',
    tag: 'LSTM · IsoForest',
  },
  {
    n: '04',
    icon: BellRing,
    title: 'Act',
    body: 'A rising risk score pushes an alert to the farmer and vet with the exact animal, a suggested isolation radius, and a one-tap report for the district officer.',
    tag: 'SMS · Push · PDF',
  },
]

export default function HowItWorks() {
  return (
    <section id="how" className="relative py-28">
      <div className="shell">
        <SectionHead
          index="02"
          eyebrow="How SCHM works"
          title={
            <>
              From a twitching ear to a district alert —{' '}
              <span className="text-signal-grad">in one pipeline.</span>
            </>
          }
          intro="Four stages run continuously, per animal, with no human in the loop until there is something worth a human's attention."
        />

        <div className="relative mt-16">
          {/* connecting spine */}
          <div className="absolute left-0 top-[52px] hidden h-px w-full bg-gradient-to-r from-transparent via-line to-transparent lg:block" />
          <div className="grid gap-6 lg:grid-cols-4">
            {STAGES.map((s, i) => (
              <Reveal key={s.n} delay={i * 0.1}>
                <motion.div
                  whileHover={{ y: -6 }}
                  transition={{ type: 'spring', stiffness: 300, damping: 22 }}
                  className="glass group relative h-full rounded-2xl p-6"
                >
                  <div className="mb-6 flex items-center justify-between">
                    <span className="grid h-11 w-11 place-items-center rounded-xl bg-signal/10 text-signal ring-1 ring-signal/20 transition-colors group-hover:bg-signal/20">
                      <s.icon className="h-5 w-5" />
                    </span>
                    <span className="font-mono text-xs text-muted">{s.n}</span>
                  </div>
                  <h3 className="font-display text-xl font-semibold text-bone">
                    {s.title}
                  </h3>
                  <p className="mt-3 text-sm leading-relaxed text-muted">
                    {s.body}
                  </p>
                  <span className="mt-5 inline-block rounded-full border border-line px-2.5 py-1 font-mono text-[10px] uppercase tracking-wider text-signal/80">
                    {s.tag}
                  </span>
                </motion.div>
              </Reveal>
            ))}
          </div>
        </div>
      </div>
    </section>
  )
}
