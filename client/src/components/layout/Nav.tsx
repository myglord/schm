import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { motion, AnimatePresence } from 'framer-motion'
import { Activity, Menu, X } from 'lucide-react'
import { cx } from '@/lib/utils'

const LINKS = [
  { label: 'Platform', href: '#how' },
  { label: 'Sensors', href: '#sensors' },
  { label: 'Intelligence', href: '#ai' },
  { label: 'Digital Twin', href: '#twin' },
  { label: 'Pricing', href: '#pricing' },
]

export function Logo({ compact = false }: { compact?: boolean }) {
  return (
    <Link to="/" className="group flex items-center gap-2.5">
      <span className="relative grid h-9 w-9 place-items-center rounded-xl bg-abyss ring-1 ring-line">
        <Activity className="h-4 w-4 text-signal" strokeWidth={2.4} />
        <span className="absolute inset-0 rounded-xl bg-signal/20 blur-md transition-opacity group-hover:opacity-100 opacity-0" />
      </span>
      {!compact && (
        <span className="flex flex-col leading-none">
          <span className="font-display text-[15px] font-semibold tracking-tight text-bone">
            SCHM
          </span>
          <span className="font-mono text-[9px] uppercase tracking-[0.24em] text-muted">
            Herd Vitals
          </span>
        </span>
      )}
    </Link>
  )
}

export default function Nav() {
  const [scrolled, setScrolled] = useState(false)
  const [open, setOpen] = useState(false)

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 24)
    onScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])

  return (
    <motion.header
      initial={{ y: -80, opacity: 0 }}
      animate={{ y: 0, opacity: 1 }}
      transition={{ duration: 0.7, ease: [0.16, 1, 0.3, 1], delay: 0.1 }}
      className="fixed inset-x-0 top-0 z-50"
    >
      <div className="shell">
        <div
          className={cx(
            'mt-4 flex items-center justify-between rounded-2xl px-4 py-2.5 transition-all duration-500',
            scrolled ? 'glass' : 'border border-transparent',
          )}
        >
          <Logo />
          <nav className="hidden items-center gap-1 lg:flex">
            {LINKS.map((l) => (
              <a
                key={l.href}
                href={l.href}
                className="rounded-lg px-3 py-2 text-sm text-muted transition-colors hover:text-bone"
              >
                {l.label}
              </a>
            ))}
          </nav>
          <div className="hidden items-center gap-2 lg:flex">
            <Link
              to="/login"
              className="rounded-lg px-3 py-2 text-sm text-muted transition-colors hover:text-bone"
            >
              Sign in
            </Link>
            <Link to="/demo" className="btn-primary text-sm">
              Request Demo
            </Link>
          </div>
          <button
            aria-label="Menu"
            onClick={() => setOpen((v) => !v)}
            className="grid h-10 w-10 place-items-center rounded-lg text-bone lg:hidden"
          >
            {open ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>

        <AnimatePresence>
          {open && (
            <motion.nav
              initial={{ opacity: 0, y: -8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              className="glass mt-2 flex flex-col gap-1 rounded-2xl p-3 lg:hidden"
            >
              {LINKS.map((l) => (
                <a
                  key={l.href}
                  href={l.href}
                  onClick={() => setOpen(false)}
                  className="rounded-lg px-3 py-2.5 text-bone/90 hover:bg-white/5"
                >
                  {l.label}
                </a>
              ))}
              <div className="mt-1 flex gap-2">
                <Link to="/login" className="btn-ghost flex-1 text-sm">
                  Sign in
                </Link>
                <Link to="/demo" className="btn-primary flex-1 text-sm">
                  Demo
                </Link>
              </div>
            </motion.nav>
          )}
        </AnimatePresence>
      </div>
    </motion.header>
  )
}
