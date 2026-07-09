import { Link } from 'react-router-dom'
import { Siren, WifiOff, MapPinOff, Stethoscope, Check } from 'lucide-react'
import { useHerd } from '@/store/herd'
import { cx } from '@/lib/utils'

const KIND_ICON = {
  fmd_risk: Siren,
  sensor_offline: WifiOff,
  geofence: MapPinOff,
  vet_note: Stethoscope,
} as const

const SEV = {
  high: { ring: 'border-alert/40', dot: 'bg-alert', text: 'text-alert' },
  watch: { ring: 'border-amber/40', dot: 'bg-amber', text: 'text-amber' },
  info: { ring: 'border-line', dot: 'bg-signal', text: 'text-signal' },
} as const

export default function Alerts() {
  const alerts = useHerd((s) => s.alerts)
  const markRead = useHerd((s) => s.markRead)
  const markAllRead = useHerd((s) => s.markAllRead)
  const unread = alerts.filter((a) => !a.read).length

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="eyebrow mb-2">Alert centre</p>
          <h1 className="font-display text-2xl font-semibold text-bone">
            {unread > 0 ? `${unread} alerts need a decision` : 'All clear'}
          </h1>
        </div>
        {unread > 0 && (
          <button
            onClick={markAllRead}
            className="flex items-center gap-2 rounded-xl border border-line px-3.5 py-2 text-sm text-muted hover:text-bone"
          >
            <Check className="h-4 w-4" /> Mark all read
          </button>
        )}
      </div>

      <div className="space-y-2.5">
        {alerts.map((a) => {
          const Icon = KIND_ICON[a.kind]
          const sev = SEV[a.severity]
          return (
            <div
              key={a.id}
              className={cx(
                'glass flex items-start gap-4 rounded-2xl border p-4',
                sev.ring,
                a.read && 'opacity-60',
              )}
            >
              <span
                className={cx(
                  'mt-0.5 grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-white/[0.03]',
                  sev.text,
                )}
              >
                <Icon className="h-4 w-4" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <p className="text-sm font-medium text-bone">{a.title}</p>
                  {!a.read && <span className={cx('h-2 w-2 rounded-full', sev.dot)} />}
                </div>
                <p className="mt-1 text-sm leading-relaxed text-muted">{a.body}</p>
                <div className="mt-2 flex items-center gap-3 font-mono text-[10px] text-muted/70">
                  <span>{new Date(a.ts).toLocaleString('en-IN')}</span>
                  <Link to={`/dashboard/animals/${a.animalId}`} className="text-signal hover:underline">
                    Open {a.animalId} →
                  </Link>
                </div>
              </div>
              {!a.read && (
                <button
                  onClick={() => markRead(a.id)}
                  className="shrink-0 rounded-lg border border-line px-2.5 py-1.5 text-xs text-muted hover:text-bone"
                >
                  Acknowledge
                </button>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}
