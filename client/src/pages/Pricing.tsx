import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Check, Sparkles, ArrowRight } from 'lucide-react'
import Nav from '@/components/layout/Nav'
import Footer from '@/components/layout/Footer'
import { PLANS } from '@/data/plans'
import { cx, inr } from '@/lib/utils'

const COMPARISON: { label: string; values: [string, string, string] }[] = [
  { label: 'Cattle capacity', values: ['Up to 50', 'Up to 300', 'Unlimited'] },
  { label: 'Farms', values: ['1', '1', 'Unlimited'] },
  { label: 'Staff seats', values: ['2', '8', 'Unlimited'] },
  { label: 'Live dashboard & herd map', values: ['✓', '✓', '✓'] },
  { label: 'AI anomaly monitoring', values: ['Core', 'Advanced', 'Custom-trained'] },
  { label: 'FMD prediction timeline', values: ['—', '✓', '✓'] },
  { label: 'Interactive digital twin', values: ['—', '✓', '✓'] },
  { label: 'Veterinarian access', values: ['—', '✓', '✓'] },
  { label: 'Alert channels', values: ['Email', 'SMS · Push · WhatsApp', 'All + webhooks'] },
  { label: 'Economic & compliance reports', values: ['Basic', '✓', '✓'] },
  { label: 'REST & streaming API', values: ['—', '—', '✓'] },
  { label: 'White-label & SSO', values: ['—', '—', '✓'] },
  { label: 'Support', values: ['Email', 'Priority', '24×7 + SLA'] },
]

export default function Pricing() {
  const [cycle, setCycle] = useState<'monthly' | 'yearly'>('monthly')

  return (
    <div className="grain relative min-h-screen overflow-hidden">
      <Nav />
      <main className="shell relative z-10 pb-24 pt-32">
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(70%_50%_at_50%_0%,rgba(52,231,255,0.1),transparent)]" />

        <div className="relative text-center">
          <p className="eyebrow mb-4">Plans & pricing</p>
          <h1 className="font-display text-[clamp(2.2rem,5vw,3.5rem)] font-semibold text-bone">
            Priced for every herd in ₹
          </h1>
          <p className="mx-auto mt-4 max-w-xl text-[15px] leading-relaxed text-muted">
            From a single smallholder barn to a state cooperative. Start with a 14-day trial —
            no card required.
          </p>

          <div className="mt-8 flex items-center justify-center gap-3">
            <span className={cx('text-sm', cycle === 'monthly' ? 'text-bone' : 'text-muted')}>Monthly</span>
            <button
              onClick={() => setCycle((c) => (c === 'monthly' ? 'yearly' : 'monthly'))}
              className="relative h-6 w-11 rounded-full border border-line bg-white/[0.04]"
              aria-label="Toggle billing cycle"
            >
              <span className={cx('absolute top-0.5 h-4 w-4 rounded-full bg-signal transition-all', cycle === 'yearly' ? 'left-6' : 'left-0.5')} />
            </button>
            <span className={cx('text-sm', cycle === 'yearly' ? 'text-bone' : 'text-muted')}>
              Yearly <span className="text-vital">· save ~20%</span>
            </span>
          </div>
        </div>

        {/* cards */}
        <div className="relative mt-12 grid gap-5 md:grid-cols-3">
          {PLANS.map((p) => {
            const price = cycle === 'yearly' ? p.yearlyMonthly : p.monthly
            return (
              <section key={p.id} className={cx('glass relative flex flex-col rounded-3xl p-6', p.popular && 'ring-1 ring-signal/40')}>
                {p.popular && (
                  <span className="absolute -top-3 left-6 flex items-center gap-1 rounded-full bg-signal px-3 py-1 font-mono text-[10px] font-semibold uppercase text-ink">
                    <Sparkles className="h-3 w-3" /> Most popular
                  </span>
                )}
                <h2 className="font-display text-xl font-semibold text-bone">{p.name}</h2>
                <p className="mt-1 text-sm text-muted">{p.tagline}</p>
                <div className="mt-5 flex items-end gap-1.5">
                  <span className="font-display text-4xl font-semibold text-bone">{inr(price)}</span>
                  <span className="mb-1.5 font-mono text-xs text-muted">/mo</span>
                </div>
                <p className="mt-1 font-mono text-[11px] text-muted">
                  {cycle === 'yearly' ? `billed ${inr(price * 12)}/yr · ` : ''}{p.cattle}
                </p>
                <ul className="mt-5 flex-1 space-y-2.5">
                  {p.features.map((f) => (
                    <li key={f} className="flex items-start gap-2 text-sm text-bone/80">
                      <Check className="mt-0.5 h-4 w-4 shrink-0 text-vital" /> {f}
                    </li>
                  ))}
                </ul>
                <Link to="/register" className={cx('mt-6 w-full', p.popular ? 'btn-primary' : 'btn-ghost')}>
                  Start free trial <ArrowRight className="h-4 w-4" />
                </Link>
              </section>
            )
          })}
        </div>

        {/* comparison table */}
        <div className="relative mt-16">
          <h2 className="mb-6 text-center font-display text-2xl font-semibold text-bone">Compare every feature</h2>
          <div className="glass overflow-x-auto rounded-3xl p-2">
            <table className="w-full min-w-[640px] text-left text-sm">
              <thead>
                <tr>
                  <th className="p-4 font-mono text-[11px] uppercase text-muted">Feature</th>
                  {PLANS.map((p) => (
                    <th key={p.id} className="p-4 text-center font-display text-base font-semibold text-bone">
                      {p.name}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {COMPARISON.map((row) => (
                  <tr key={row.label} className="border-t border-line">
                    <td className="p-4 text-muted">{row.label}</td>
                    {row.values.map((v, i) => (
                      <td key={i} className="p-4 text-center">
                        {v === '✓' ? (
                          <Check className="mx-auto h-4 w-4 text-vital" />
                        ) : v === '—' ? (
                          <span className="text-muted/40">—</span>
                        ) : (
                          <span className="text-bone">{v}</span>
                        )}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="relative mt-14 text-center">
          <p className="text-muted">Need a cooperative or government deployment?</p>
          <Link to="/demo" className="btn-ghost mt-4">
            Talk to sales <ArrowRight className="h-4 w-4" />
          </Link>
        </div>
      </main>
      <Footer />
    </div>
  )
}
