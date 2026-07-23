import { useEffect, useState } from 'react'
import { NavLink, Outlet, Navigate, useNavigate } from 'react-router-dom'
import { AnimatePresence, motion } from 'framer-motion'
import {
  LayoutGrid,
  Beef,
  Siren,
  Boxes,
  BrainCircuit,
  FileBarChart,
  CreditCard,
  Settings,
  Bell,
  LogOut,
  ShieldCheck,
  X,
} from 'lucide-react'
import { useAuth } from '@/store/auth'
import { useHerd, startLiveSync, stopLiveSync } from '@/store/herd'
import { can, ROLE_LABELS } from '@/lib/roles'
import { cx } from '@/lib/utils'
import { Logo } from '@/components/layout/Nav'

const NAV = [
  { to: '/dashboard', end: true, surface: 'overview', label: 'Overview', icon: LayoutGrid },
  { to: '/dashboard/animals', surface: 'animals', label: 'Animals', icon: Beef },
  { to: '/dashboard/alerts', surface: 'alerts', label: 'Alerts', icon: Siren },
  { to: '/dashboard/twin', surface: 'twin', label: 'Digital Twin', icon: Boxes },
  { to: '/dashboard/ai', surface: 'ai', label: 'AI Lab', icon: BrainCircuit, soon: true },
  { to: '/dashboard/reports', surface: 'reports', label: 'Reports', icon: FileBarChart, soon: true },
  { to: '/dashboard/billing', surface: 'billing', label: 'Billing', icon: CreditCard, soon: true },
  { to: '/dashboard/settings', surface: 'settings', label: 'Settings', icon: Settings, soon: true },
]

export function Protected({ children }: { children: React.ReactNode }) {
  const user = useAuth((s) => s.user)
  if (!user) return <Navigate to="/login" replace />
  return <>{children}</>
}

export default function Shell() {
  const { user, logout } = useAuth()
  const nav = useNavigate()
  const alerts = useHerd((s) => s.alerts)
  const markAllRead = useHerd((s) => s.markAllRead)
  const [bellOpen, setBellOpen] = useState(false)
  const unread = alerts.filter((a) => !a.read).length

  useEffect(() => {
    startLiveSync()
  }, [])

  if (!user) return null

  return (
    <div className="flex min-h-screen bg-ink">
      {/* sidebar */}
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-60 flex-col border-r border-line bg-abyss/60 px-4 py-6 backdrop-blur lg:flex">
        <Logo />
        <nav className="mt-10 flex flex-1 flex-col gap-1">
          {NAV.filter((n) => can(user.role, n.surface)).map((n) => (
            <NavLink
              key={n.to}
              to={n.to}
              end={n.end}
              className={({ isActive }) =>
                cx(
                  'group flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm transition-colors',
                  isActive
                    ? 'bg-signal/10 text-bone ring-1 ring-signal/25'
                    : 'text-muted hover:bg-white/[0.04] hover:text-bone',
                )
              }
            >
              <n.icon className="h-4 w-4" />
              {n.label}
              {n.soon && (
                <span className="ml-auto rounded-full border border-line px-1.5 py-0.5 font-mono text-[9px] uppercase text-muted">
                  soon
                </span>
              )}
            </NavLink>
          ))}
        </nav>
        <div className="rounded-2xl border border-line bg-white/[0.02] p-3">
          <div className="flex items-center gap-2.5">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-signal/15 font-display text-sm font-semibold text-signal">
              {user.name.slice(0, 1)}
            </span>
            <div className="min-w-0">
              <p className="truncate text-sm font-medium text-bone">{user.name}</p>
              <p className="flex items-center gap-1 font-mono text-[10px] text-muted">
                <ShieldCheck className="h-3 w-3 text-vital" />
                {ROLE_LABELS[user.role]}
              </p>
            </div>
          </div>
          <button
            onClick={() => {
              stopLiveSync()
              logout()
              nav('/')
            }}
            className="mt-3 flex w-full items-center justify-center gap-2 rounded-lg border border-line py-2 text-xs text-muted transition-colors hover:border-alert/40 hover:text-alert-soft"
          >
            <LogOut className="h-3.5 w-3.5" /> Sign out
          </button>
        </div>
      </aside>

      {/* main */}
      <div className="flex min-w-0 flex-1 flex-col lg:pl-60">
        {/* topbar */}
        <header className="sticky top-0 z-30 border-b border-line bg-ink/80 backdrop-blur">
          <div className="flex items-center justify-between gap-4 px-5 py-3 md:px-8">
            <div className="lg:hidden">
              <Logo compact />
            </div>
            <div className="hidden items-center gap-3 lg:flex">
              <p className="font-display text-sm font-medium text-bone">{user.farm}</p>
              <span className="flex items-center gap-1.5 rounded-full border border-line px-2.5 py-1 font-mono text-[10px] text-vital">
                <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-vital" />
                LIVE · 1 Hz
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={() => setBellOpen((v) => !v)}
                className="relative grid h-10 w-10 place-items-center rounded-xl border border-line text-muted transition-colors hover:text-bone"
                aria-label={`Notifications, ${unread} unread`}
              >
                <Bell className="h-4 w-4" />
                {unread > 0 && (
                  <span className="absolute -right-1 -top-1 grid h-5 min-w-5 place-items-center rounded-full bg-alert px-1 font-mono text-[10px] font-semibold text-white">
                    {unread}
                  </span>
                )}
              </button>
            </div>
          </div>
        </header>

        <main className="min-w-0 flex-1 px-5 py-6 md:px-8">
          <Outlet />
        </main>
      </div>

      {/* notifications drawer */}
      <AnimatePresence>
        {bellOpen && (
          <>
            <motion.button
              aria-label="Close notifications"
              className="fixed inset-0 z-40 bg-ink/60 backdrop-blur-sm"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setBellOpen(false)}
            />
            <motion.aside
              initial={{ x: 420 }}
              animate={{ x: 0 }}
              exit={{ x: 420 }}
              transition={{ type: 'spring', stiffness: 320, damping: 32 }}
              className="fixed inset-y-0 right-0 z-50 flex w-full max-w-md flex-col border-l border-line bg-abyss p-5"
            >
              <div className="mb-4 flex items-center justify-between">
                <h2 className="font-display text-lg font-semibold text-bone">
                  Notifications
                </h2>
                <div className="flex items-center gap-2">
                  <button
                    onClick={markAllRead}
                    className="rounded-lg border border-line px-2.5 py-1.5 text-xs text-muted hover:text-bone"
                  >
                    Mark all read
                  </button>
                  <button
                    onClick={() => setBellOpen(false)}
                    className="grid h-8 w-8 place-items-center rounded-lg border border-line text-muted hover:text-bone"
                    aria-label="Close"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>
              <div className="flex-1 space-y-2 overflow-y-auto pr-1">
                {alerts.map((a) => (
                  <AlertRow key={a.id} id={a.id} />
                ))}
              </div>
            </motion.aside>
          </>
        )}
      </AnimatePresence>
    </div>
  )
}

function AlertRow({ id }: { id: string }) {
  const alert = useHerd((s) => s.alerts.find((a) => a.id === id))
  const markRead = useHerd((s) => s.markRead)
  if (!alert) return null
  const toneRing =
    alert.severity === 'high'
      ? 'border-alert/40'
      : alert.severity === 'watch'
        ? 'border-amber/40'
        : 'border-line'
  return (
    <button
      onClick={() => markRead(alert.id)}
      className={cx(
        'w-full rounded-xl border bg-white/[0.02] p-3.5 text-left transition-colors hover:bg-white/[0.05]',
        toneRing,
        alert.read && 'opacity-55',
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-medium text-bone">{alert.title}</p>
        {!alert.read && <span className="h-2 w-2 shrink-0 rounded-full bg-signal" />}
      </div>
      <p className="mt-1 text-xs leading-relaxed text-muted">{alert.body}</p>
      <p className="mt-2 font-mono text-[10px] text-muted/70">
        {new Date(alert.ts).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}
      </p>
    </button>
  )
}
