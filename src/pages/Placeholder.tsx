import { Link } from 'react-router-dom'
import { ArrowLeft } from 'lucide-react'
import { Logo } from '@/components/layout/Nav'
import VitalWave from '@/components/viz/VitalWave'
import SensorMesh from '@/components/viz/SensorMesh'

/** On-brand holding page for app surfaces still being wired up. */
export default function Placeholder({
  title,
  blurb,
  tone = 'signal',
}: {
  title: string
  blurb: string
  tone?: 'signal' | 'vital' | 'alert'
}) {
  return (
    <div className="grain relative grid min-h-screen place-items-center overflow-hidden">
      <SensorMesh className="absolute inset-0 h-full w-full opacity-40" />
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(80%_60%_at_50%_0%,rgba(52,231,255,0.12),transparent)]" />
      <div className="relative z-10 mx-auto max-w-lg px-6 text-center">
        <div className="mb-10 flex justify-center">
          <Logo />
        </div>
        <p className="eyebrow mb-4">Console module</p>
        <h1 className="font-display text-[clamp(2rem,5vw,3rem)] font-semibold text-bone">
          {title}
        </h1>
        <p className="mx-auto mt-4 max-w-sm text-[15px] leading-relaxed text-muted">
          {blurb}
        </p>
        <div className="mx-auto my-8 max-w-xs">
          <VitalWave tone={tone} intensity={0.3} height={70} />
        </div>
        <Link to="/" className="btn-ghost group">
          <ArrowLeft className="h-4 w-4 transition-transform group-hover:-translate-x-0.5" />
          Back to the story
        </Link>
      </div>
    </div>
  )
}
