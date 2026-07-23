import { ShieldCheck, Building2, Users, Beef, Cpu, AlertTriangle, IndianRupee, Activity } from 'lucide-react'
import { useApi } from '@/lib/useApi'
import { inr, cx } from '@/lib/utils'

type Stats = {
  farms: number
  users: number
  animals: number
  devices: number
  highRisk: number
  openAlerts: number
  activeSubscriptions: number
  revenuePaise: number
  model: { trained: boolean; version: string; metrics?: Record<string, number> }
}
type FarmRow = {
  id: string
  name: string
  location: string | null
  _count: { users: number; animals: number; devices: number; alerts: number }
  subscription: { plan: string; status: string; cycle: string } | null
}

export default function Admin() {
  const { data: stats } = useApi<Stats>('/admin/stats')
  const { data: farmsData } = useApi<{ farms: FarmRow[] }>('/admin/farms')

  return (
    <div className="space-y-6">
      <div>
        <p className="eyebrow mb-2">Platform admin</p>
        <h1 className="flex items-center gap-2 font-display text-2xl font-semibold text-bone">
          <ShieldCheck className="h-5 w-5 text-vital" /> SCHM control plane
        </h1>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Kpi icon={Building2} label="Farms" value={stats?.farms} />
        <Kpi icon={Users} label="Users" value={stats?.users} />
        <Kpi icon={Beef} label="Animals" value={stats?.animals} />
        <Kpi icon={Cpu} label="Devices" value={stats?.devices} />
        <Kpi icon={AlertTriangle} label="High risk" value={stats?.highRisk} tone="alert" />
        <Kpi icon={Activity} label="Open alerts" value={stats?.openAlerts} tone="amber" />
        <Kpi icon={ShieldCheck} label="Active subs" value={stats?.activeSubscriptions} tone="vital" />
        <Kpi icon={IndianRupee} label="Revenue" value={stats ? inr(stats.revenuePaise / 100) : undefined} isText tone="vital" />
      </div>

      {/* model status */}
      {stats?.model && (
        <section className="glass flex flex-wrap items-center gap-4 rounded-2xl p-5">
          <span className="grid h-11 w-11 place-items-center rounded-2xl bg-signal/15">
            <Cpu className="h-5 w-5 text-signal" />
          </span>
          <div className="flex-1">
            <p className="text-sm font-medium text-bone">FMD classifier · {stats.model.version}</p>
            <p className="font-mono text-[11px] text-muted">
              {stats.model.trained ? 'Trained model live' : 'Heuristic fallback'}
              {stats.model.metrics?.accuracy != null && ` · accuracy ${stats.model.metrics.accuracy.toFixed(3)}`}
              {stats.model.metrics?.rocAuc != null && ` · ROC-AUC ${stats.model.metrics.rocAuc.toFixed(3)}`}
            </p>
          </div>
          <span className="rounded-full bg-vital/10 px-3 py-1.5 font-mono text-[10px] uppercase text-vital">operational</span>
        </section>
      )}

      {/* farms table */}
      <section className="glass rounded-2xl p-5">
        <h2 className="mb-3 text-sm font-medium text-bone">Farms</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="font-mono text-[10px] uppercase text-muted">
                <th className="pb-2 font-normal">Farm</th>
                <th className="pb-2 text-right font-normal">Users</th>
                <th className="pb-2 text-right font-normal">Animals</th>
                <th className="pb-2 text-right font-normal">Devices</th>
                <th className="pb-2 text-right font-normal">Plan</th>
              </tr>
            </thead>
            <tbody>
              {farmsData?.farms.map((f) => (
                <tr key={f.id} className="border-t border-line">
                  <td className="py-2.5">
                    <p className="font-medium text-bone">{f.name}</p>
                    {f.location && <p className="font-mono text-[10px] text-muted">{f.location}</p>}
                  </td>
                  <td className="py-2.5 text-right tabular-nums text-muted">{f._count.users}</td>
                  <td className="py-2.5 text-right tabular-nums text-muted">{f._count.animals}</td>
                  <td className="py-2.5 text-right tabular-nums text-muted">{f._count.devices}</td>
                  <td className="py-2.5 text-right">
                    {f.subscription ? (
                      <span
                        className={cx(
                          'rounded-full px-2 py-0.5 font-mono text-[9px] uppercase',
                          f.subscription.status === 'active' ? 'bg-vital/10 text-vital' : 'bg-signal/10 text-signal',
                        )}
                      >
                        {f.subscription.plan}
                      </span>
                    ) : (
                      <span className="font-mono text-[10px] text-muted">—</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  )
}

function Kpi({ icon: Icon, label, value, tone, isText }: { icon: typeof Building2; label: string; value?: number | string; tone?: 'alert' | 'amber' | 'vital'; isText?: boolean }) {
  const toneCls = tone === 'alert' ? 'text-alert' : tone === 'amber' ? 'text-amber' : tone === 'vital' ? 'text-vital' : 'text-bone'
  return (
    <div className="glass rounded-2xl p-5">
      <div className="flex items-center justify-between">
        <span className="font-mono text-[10px] uppercase tracking-wide text-muted">{label}</span>
        <Icon className={cx('h-4 w-4', toneCls)} />
      </div>
      <p className={cx('mt-2 font-display font-semibold tabular-nums', isText ? 'text-2xl' : 'text-3xl', toneCls)}>
        {value ?? '—'}
      </p>
    </div>
  )
}
