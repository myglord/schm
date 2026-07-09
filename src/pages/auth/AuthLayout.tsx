import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { motion } from 'framer-motion'
import { Logo } from '@/components/layout/Nav'
import HoloCow from '@/components/viz/HoloCow'
import VitalWave from '@/components/viz/VitalWave'
import SensorMesh from '@/components/viz/SensorMesh'

/**
 * Split auth shell: quiet form column on the left, a living slice of the
 * product on the right — the twin keeps streaming while you sign in.
 */
export default function AuthLayout({
  title,
  sub,
  children,
  footer,
}: {
  title: string
  sub: string
  children: ReactNode
  footer: ReactNode
}) {
  return (
    <div className="grid min-h-screen lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      {/* form column */}
      <div className="relative flex flex-col px-6 py-8 md:px-14">
        <Logo />
        <motion.div
          initial={{ opacity: 0, y: 18 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.7, ease: [0.16, 1, 0.3, 1] }}
          className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center py-12"
        >
          <p className="eyebrow mb-3">Console access</p>
          <h1 className="font-display text-3xl font-semibold text-bone">{title}</h1>
          <p className="mt-2 text-sm leading-relaxed text-muted">{sub}</p>
          <div className="mt-8">{children}</div>
        </motion.div>
        <p className="text-sm text-muted">{footer}</p>
      </div>

      {/* cinematic column */}
      <div className="grain relative hidden overflow-hidden border-l border-line bg-abyss/50 lg:block">
        <SensorMesh className="absolute inset-0 h-full w-full opacity-50" />
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(80%_60%_at_50%_30%,rgba(52,231,255,0.14),transparent)]" />
        <div className="relative flex h-full flex-col items-center justify-center p-12">
          <div className="w-full max-w-md animate-drift">
            <HoloCow className="aspect-[4/3] w-full" />
          </div>
          <div className="glass mt-6 w-full max-w-md rounded-2xl px-5 py-4">
            <div className="flex items-center justify-between font-mono text-[11px] text-muted">
              <span>Green Valley Dairy · live</span>
              <span className="flex items-center gap-1.5 text-vital">
                <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-vital" />
                48 animals streaming
              </span>
            </div>
            <VitalWave tone="signal" intensity={0.2} height={44} />
          </div>
          <p className="mt-8 max-w-sm text-center text-sm leading-relaxed text-muted">
            “SCHM flagged a cow six days before our vet could see anything. The
            outbreak stopped at one animal.”
          </p>
          <p className="mt-2 font-mono text-[11px] text-muted/70">
            — Rajwinder Kaur, Green Valley Dairy
          </p>
        </div>
      </div>

      <span className="sr-only">
        <Link to="/">Back to home</Link>
      </span>
    </div>
  )
}
