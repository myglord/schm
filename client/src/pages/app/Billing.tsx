import { useState } from 'react'
import { Check, CreditCard, Loader2, Sparkles, Receipt } from 'lucide-react'
import { api } from '@/lib/api'
import { useApi } from '@/lib/useApi'
import { useAuth } from '@/store/auth'
import { cx, inr } from '@/lib/utils'

type PlanId = 'starter' | 'professional' | 'enterprise'
type Plan = { id: PlanId; name: string; tagline: string; monthly: number; yearlyMonthly: number; cattle: string; popular?: boolean; features: string[] }
type Subscription = { plan: PlanId; cycle: 'monthly' | 'yearly'; status: string; seats: number; currentPeriodEnd: string | null } | null
type Invoice = { id: string; number: string; plan: PlanId; cycle: string; amount: number; currency: string; status: string; issuedAt: string; paidAt: string | null }

const STATUS_TONE: Record<string, string> = {
  active: 'text-vital bg-vital/10',
  trialing: 'text-signal bg-signal/10',
  past_due: 'text-amber bg-amber/10',
  canceled: 'text-alert bg-alert/10',
}

export default function Billing() {
  const role = useAuth((s) => s.user?.role)
  const canManage = role === 'farm_owner' || role === 'super_admin'
  const { data: plansData } = useApi<{ plans: Plan[] }>('/billing/plans')
  const { data: subData, reload: reloadSub } = useApi<{ subscription: Subscription }>('/billing/subscription')
  const { data: invData, reload: reloadInv } = useApi<{ invoices: Invoice[] }>('/billing/invoices')
  const [cycle, setCycle] = useState<'monthly' | 'yearly'>('monthly')
  const [busy, setBusy] = useState<PlanId | null>(null)

  const sub = subData?.subscription
  const plans = plansData?.plans ?? []

  async function upgrade(plan: PlanId) {
    if (!canManage) return
    setBusy(plan)
    try {
      // 1) create a gateway order  2) confirm payment (mock webhook)
      const { order } = await api.post<{ order: { id: string } }>('/billing/checkout', { plan, cycle })
      await api.post('/billing/confirm', { plan, cycle, orderId: order.id })
      reloadSub()
      reloadInv()
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <p className="eyebrow mb-2">Billing</p>
        <h1 className="font-display text-2xl font-semibold text-bone">Subscription & invoices</h1>
      </div>

      {/* current subscription */}
      <section className="glass flex flex-wrap items-center justify-between gap-4 rounded-2xl p-5">
        <div className="flex items-center gap-4">
          <span className="grid h-12 w-12 place-items-center rounded-2xl bg-signal/15">
            <CreditCard className="h-5 w-5 text-signal" />
          </span>
          <div>
            <p className="font-mono text-[10px] uppercase tracking-wide text-muted">Current plan</p>
            <p className="font-display text-xl font-semibold capitalize text-bone">
              {sub ? sub.plan : 'No plan'}{' '}
              {sub && <span className="font-mono text-xs text-muted">· {sub.cycle}</span>}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-5 text-right">
          {sub && (
            <div>
              <p className="font-mono text-[10px] uppercase tracking-wide text-muted">Renews</p>
              <p className="text-sm text-bone">
                {sub.currentPeriodEnd ? new Date(sub.currentPeriodEnd).toLocaleDateString('en-IN', { dateStyle: 'medium' }) : '—'}
              </p>
            </div>
          )}
          <span className={cx('rounded-full px-3 py-1.5 font-mono text-[10px] uppercase', STATUS_TONE[sub?.status ?? ''] ?? 'text-muted bg-white/[0.04]')}>
            {sub?.status ?? 'inactive'}
          </span>
        </div>
      </section>

      {/* cycle toggle */}
      <div className="flex items-center justify-center gap-3">
        <span className={cx('text-sm', cycle === 'monthly' ? 'text-bone' : 'text-muted')}>Monthly</span>
        <button
          onClick={() => setCycle((c) => (c === 'monthly' ? 'yearly' : 'monthly'))}
          className="relative h-6 w-11 rounded-full border border-line bg-white/[0.04] transition-colors"
          aria-label="Toggle billing cycle"
        >
          <span className={cx('absolute top-0.5 h-4 w-4 rounded-full bg-signal transition-all', cycle === 'yearly' ? 'left-6' : 'left-0.5')} />
        </button>
        <span className={cx('text-sm', cycle === 'yearly' ? 'text-bone' : 'text-muted')}>
          Yearly <span className="text-vital">· save ~20%</span>
        </span>
      </div>

      {/* plans */}
      <div className="grid gap-4 md:grid-cols-3">
        {plans.map((p) => {
          const price = cycle === 'yearly' ? p.yearlyMonthly : p.monthly
          const current = sub?.plan === p.id
          return (
            <section
              key={p.id}
              className={cx(
                'glass relative flex flex-col rounded-2xl p-5',
                p.popular && 'ring-1 ring-signal/30',
              )}
            >
              {p.popular && (
                <span className="absolute -top-2.5 left-5 flex items-center gap-1 rounded-full bg-signal px-2.5 py-0.5 font-mono text-[9px] font-semibold uppercase text-ink">
                  <Sparkles className="h-3 w-3" /> Popular
                </span>
              )}
              <h3 className="font-display text-lg font-semibold text-bone">{p.name}</h3>
              <p className="mt-1 text-xs text-muted">{p.tagline}</p>
              <div className="mt-4 flex items-end gap-1">
                <span className="font-display text-3xl font-semibold text-bone">{inr(price)}</span>
                <span className="mb-1 font-mono text-[11px] text-muted">/mo</span>
              </div>
              <p className="mt-1 font-mono text-[10px] text-muted">{p.cattle}</p>
              <ul className="mt-4 flex-1 space-y-2">
                {p.features.map((f) => (
                  <li key={f} className="flex items-start gap-2 text-xs text-bone/80">
                    <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-vital" /> {f}
                  </li>
                ))}
              </ul>
              <button
                onClick={() => upgrade(p.id)}
                disabled={current || busy !== null || !canManage}
                className={cx(
                  'mt-5 w-full text-sm',
                  current ? 'btn-ghost !cursor-default opacity-60' : p.popular ? 'btn-primary' : 'btn-ghost',
                  '!py-2.5',
                )}
              >
                {busy === p.id ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : current ? (
                  'Current plan'
                ) : !canManage ? (
                  'Owner only'
                ) : (
                  `Switch to ${p.name}`
                )}
              </button>
            </section>
          )
        })}
      </div>
      {!canManage && (
        <p className="text-center font-mono text-[11px] text-muted">
          Only the farm owner or an admin can change the subscription.
        </p>
      )}

      {/* invoices */}
      <section className="glass rounded-2xl p-5">
        <div className="mb-3 flex items-center gap-2">
          <Receipt className="h-4 w-4 text-signal" />
          <h2 className="text-sm font-medium text-bone">Invoices</h2>
        </div>
        {!invData?.invoices.length ? (
          <p className="py-6 text-center text-sm text-muted">No invoices yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="font-mono text-[10px] uppercase text-muted">
                  <th className="pb-2 font-normal">Number</th>
                  <th className="pb-2 font-normal">Plan</th>
                  <th className="pb-2 font-normal">Date</th>
                  <th className="pb-2 text-right font-normal">Amount</th>
                  <th className="pb-2 text-right font-normal">Status</th>
                </tr>
              </thead>
              <tbody>
                {invData.invoices.map((inv) => (
                  <tr key={inv.id} className="border-t border-line">
                    <td className="py-2.5 font-mono text-xs text-bone">{inv.number}</td>
                    <td className="py-2.5 capitalize text-muted">{inv.plan} · {inv.cycle}</td>
                    <td className="py-2.5 text-muted">{new Date(inv.issuedAt).toLocaleDateString('en-IN', { dateStyle: 'medium' })}</td>
                    <td className="py-2.5 text-right tabular-nums text-bone">{inr(inv.amount / 100)}</td>
                    <td className="py-2.5 text-right">
                      <span className={cx('rounded-full px-2 py-0.5 font-mono text-[9px] uppercase', inv.status === 'paid' ? 'bg-vital/10 text-vital' : 'bg-amber/10 text-amber')}>
                        {inv.status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  )
}
