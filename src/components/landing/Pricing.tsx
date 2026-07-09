import { useState } from 'react'
import { Link } from 'react-router-dom'
import { motion } from 'framer-motion'
import { Check, Sparkles } from 'lucide-react'
import Reveal from '@/components/common/Reveal'
import SectionHead from '@/components/common/SectionHead'
import { PLANS } from '@/data/plans'
import { inr, cx } from '@/lib/utils'

export default function Pricing() {
  const [yearly, setYearly] = useState(false)

  return (
    <section id="pricing" className="relative py-28">
      <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-line to-transparent" />
      <div className="shell">
        <SectionHead
          index="08"
          eyebrow="Subscription plans"
          align="center"
          title={
            <>
              Priced for Indian farms,{' '}
              <span className="text-signal-grad">not Silicon Valley.</span>
            </>
          }
          intro="Every plan includes the sensors-to-alerts pipeline. Scale up as your herd grows — cancel anytime, keep your data."
        />

        {/* billing toggle */}
        <Reveal delay={0.1}>
          <div className="mt-10 flex items-center justify-center gap-4">
            <span className={cx('text-sm', !yearly ? 'text-bone' : 'text-muted')}>
              Monthly
            </span>
            <button
              onClick={() => setYearly((v) => !v)}
              className="relative h-7 w-14 rounded-full border border-line bg-abyss"
              aria-label="Toggle yearly billing"
            >
              <motion.span
                className="absolute top-1 h-5 w-5 rounded-full bg-signal"
                animate={{ left: yearly ? 32 : 4 }}
                transition={{ type: 'spring', stiffness: 400, damping: 26 }}
              />
            </button>
            <span className={cx('text-sm', yearly ? 'text-bone' : 'text-muted')}>
              Yearly
              <span className="ml-2 rounded-full bg-vital/15 px-2 py-0.5 font-mono text-[10px] text-vital">
                save 20%
              </span>
            </span>
          </div>
        </Reveal>

        <div className="mt-12 grid gap-5 lg:grid-cols-3">
          {PLANS.map((p, i) => {
            const price = yearly ? p.yearlyMonthly : p.monthly
            return (
              <Reveal key={p.id} delay={i * 0.1}>
                <motion.div
                  whileHover={{ y: -6 }}
                  className={cx(
                    'glass relative flex h-full flex-col rounded-3xl p-7',
                    p.popular && 'ring-1 ring-signal/40',
                  )}
                >
                  {p.popular && (
                    <span className="absolute -top-3 left-7 inline-flex items-center gap-1.5 rounded-full bg-signal px-3 py-1 font-mono text-[10px] uppercase tracking-wide text-ink">
                      <Sparkles className="h-3 w-3" /> Most chosen
                    </span>
                  )}
                  <h3 className="font-display text-2xl font-semibold text-bone">
                    {p.name}
                  </h3>
                  <p className="mt-2 min-h-[40px] text-sm text-muted">{p.tagline}</p>

                  <div className="mt-6 flex items-end gap-1">
                    <span className="font-display text-4xl font-semibold text-bone tabular-nums">
                      {inr(price)}
                    </span>
                    <span className="mb-1 text-sm text-muted">/mo</span>
                  </div>
                  <p className="mt-1 font-mono text-[11px] text-muted">
                    {yearly ? `${inr(price * 12)} billed yearly` : 'billed monthly'} ·{' '}
                    {p.cattle}
                  </p>

                  <Link
                    to="/checkout"
                    className={cx(
                      'mt-6',
                      p.popular ? 'btn-primary' : 'btn-ghost',
                    )}
                  >
                    {p.id === 'enterprise' ? 'Talk to sales' : 'Start free trial'}
                  </Link>

                  <ul className="mt-7 space-y-3 border-t border-line pt-6">
                    {p.features.map((f) => (
                      <li key={f} className="flex items-start gap-3 text-sm text-bone/85">
                        <Check
                          className={cx(
                            'mt-0.5 h-4 w-4 shrink-0',
                            p.popular ? 'text-signal' : 'text-vital',
                          )}
                        />
                        {f}
                      </li>
                    ))}
                  </ul>
                </motion.div>
              </Reveal>
            )
          })}
        </div>

        <Reveal delay={0.15}>
          <p className="mt-8 text-center text-sm text-muted">
            All prices in ₹ (INR), exclusive of GST. UPI, cards, net-banking &
            Razorpay supported.{' '}
            <Link to="/pricing" className="text-signal hover:underline">
              Compare all features →
            </Link>
          </p>
        </Reveal>
      </div>
    </section>
  )
}
