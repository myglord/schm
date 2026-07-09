import { motion } from 'framer-motion'
import Reveal from '@/components/common/Reveal'
import SectionHead from '@/components/common/SectionHead'

const METRICS = [
  { k: 'Recall (FMD)', v: '97.4%' },
  { k: 'Precision', v: '94.1%' },
  { k: 'ROC-AUC', v: '0.981' },
  { k: 'False alerts / 100 hd / mo', v: '0.6' },
]

// prodrome curve points (risk vs day). Symptom onset at day 0.
const RISK = [4, 5, 6, 9, 14, 22, 35, 52, 68, 79, 88, 94]
const W = 560
const H = 200
const path = RISK.map((r, i) => {
  const x = (i / (RISK.length - 1)) * W
  const y = H - (r / 100) * (H - 20) - 10
  return `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`
}).join(' ')
const area = `${path} L${W},${H} L0,${H} Z`

export default function AIIntelligence() {
  return (
    <section id="ai" className="relative overflow-hidden py-28">
      <div className="pointer-events-none absolute right-0 top-0 h-full w-1/2 bg-[radial-gradient(60%_50%_at_80%_20%,rgba(52,231,255,0.1),transparent)]" />
      <div className="shell relative">
        <div className="grid items-center gap-14 lg:grid-cols-[1.05fr_0.95fr]">
          <div>
            <SectionHead
              index="04"
              eyebrow="AI intelligence"
              title={
                <>
                  Two models. One watches for the{' '}
                  <span className="text-signal-grad">known</span>, one for the{' '}
                  <span className="text-alert">unknown.</span>
                </>
              }
              intro="A sequence model learns the exact fever-then-lethargy fingerprint of FMD from thousands of confirmed cases. An unsupervised model flags any animal drifting away from its own healthy baseline — including diseases we haven't trained on yet."
            />
            <div className="mt-8 grid grid-cols-2 gap-3">
              {METRICS.map((m, i) => (
                <Reveal key={m.k} delay={i * 0.06}>
                  <div className="glass rounded-xl p-4">
                    <p className="font-display text-2xl font-semibold text-bone">
                      {m.v}
                    </p>
                    <p className="mt-1 font-mono text-[10px] uppercase tracking-wide text-muted">
                      {m.k}
                    </p>
                  </div>
                </Reveal>
              ))}
            </div>
          </div>

          <Reveal delay={0.15}>
            <div className="glass grain relative overflow-hidden rounded-3xl p-6">
              <div className="mb-4 flex items-center justify-between">
                <p className="eyebrow">Risk timeline · cow A-2214</p>
                <span className="rounded-full bg-alert/15 px-2.5 py-1 font-mono text-[10px] text-alert">
                  ALERT −6d
                </span>
              </div>
              <svg viewBox={`0 0 ${W} ${H}`} className="w-full">
                <defs>
                  <linearGradient id="riskfill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0" stopColor="#FF5C4E" stopOpacity="0.35" />
                    <stop offset="1" stopColor="#FF5C4E" stopOpacity="0" />
                  </linearGradient>
                  <linearGradient id="riskline" x1="0" y1="0" x2="1" y2="0">
                    <stop offset="0" stopColor="#34E7FF" />
                    <stop offset="0.6" stopColor="#FFB454" />
                    <stop offset="1" stopColor="#FF5C4E" />
                  </linearGradient>
                </defs>
                {[0.25, 0.5, 0.75].map((g) => (
                  <line
                    key={g}
                    x1="0"
                    x2={W}
                    y1={H * g}
                    y2={H * g}
                    stroke="rgba(139,164,190,0.1)"
                  />
                ))}
                <motion.path
                  d={area}
                  fill="url(#riskfill)"
                  initial={{ opacity: 0 }}
                  whileInView={{ opacity: 1 }}
                  viewport={{ once: true }}
                  transition={{ duration: 1, delay: 0.4 }}
                />
                <motion.path
                  d={path}
                  fill="none"
                  stroke="url(#riskline)"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  initial={{ pathLength: 0 }}
                  whileInView={{ pathLength: 1 }}
                  viewport={{ once: true }}
                  transition={{ duration: 1.4, ease: 'easeInOut' }}
                />
                {/* detection marker at day -6 (index 5) */}
                <g transform={`translate(${(5 / (RISK.length - 1)) * W}, ${H - (RISK[5] / 100) * (H - 20) - 10})`}>
                  <circle r="5" fill="#FFB454" />
                  <circle r="10" fill="none" stroke="#FFB454" strokeOpacity="0.5" />
                </g>
              </svg>
              <div className="mt-3 flex justify-between font-mono text-[10px] text-muted">
                <span>−11d</span>
                <span className="text-amber">SCHM alert −6d</span>
                <span className="text-alert">visible symptom · day 0</span>
              </div>
            </div>
          </Reveal>
        </div>
      </div>
    </section>
  )
}
