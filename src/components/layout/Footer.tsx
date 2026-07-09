import { Link } from 'react-router-dom'
import { Logo } from './Nav'
import VitalWave from '@/components/viz/VitalWave'

const COLS = [
  {
    title: 'Platform',
    links: ['Sensor Ecosystem', 'AI Intelligence', 'Digital Twin', 'Live Telemetry', 'Reports'],
  },
  {
    title: 'Solutions',
    links: ['Dairy Farms', 'Feedlots', 'Veterinarians', 'Government', 'Researchers'],
  },
  {
    title: 'Company',
    links: ['About', 'Field Trials', 'Press', 'Careers', 'Contact'],
  },
]

export default function Footer() {
  return (
    <footer className="relative mt-24 overflow-hidden border-t border-line bg-abyss/60">
      <VitalWave tone="vital" intensity={0.15} height={60} className="opacity-40" />
      <div className="shell grid gap-12 py-16 md:grid-cols-[1.4fr_repeat(3,1fr)]">
        <div className="max-w-xs">
          <Logo />
          <p className="mt-4 text-sm leading-relaxed text-muted">
            Preclinical Foot-and-Mouth Disease detection for the herds that feed a
            nation. Built with veterinarians, deployed at the edge.
          </p>
          <div className="mt-5 flex items-center gap-2 font-mono text-[11px] text-vital">
            <span className="h-2 w-2 animate-pulse rounded-full bg-vital" />
            All systems operational · Pune, IN
          </div>
        </div>
        {COLS.map((c) => (
          <div key={c.title}>
            <p className="eyebrow mb-4">{c.title}</p>
            <ul className="space-y-3">
              {c.links.map((l) => (
                <li key={l}>
                  <a href="#" className="text-sm text-muted transition-colors hover:text-bone">
                    {l}
                  </a>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <div className="shell flex flex-col items-start justify-between gap-4 border-t border-line py-6 text-xs text-muted md:flex-row md:items-center">
        <p>© {new Date().getFullYear()} SCHM Livestock Intelligence Pvt. Ltd.</p>
        <div className="flex gap-5">
          <Link to="/login" className="hover:text-bone">Console</Link>
          <a href="#" className="hover:text-bone">Privacy</a>
          <a href="#" className="hover:text-bone">Terms</a>
          <a href="#" className="hover:text-bone">Data & AI Ethics</a>
        </div>
      </div>
    </footer>
  )
}
