import { Link } from 'react-router-dom'
import { ArrowUpRight } from 'lucide-react'
import Nav from '@/components/layout/Nav'
import Footer from '@/components/layout/Footer'
import Reveal from '@/components/common/Reveal'
import VitalWave from '@/components/viz/VitalWave'

import Hero from '@/components/landing/Hero'
import DiseaseChallenge from '@/components/landing/DiseaseChallenge'
import HowItWorks from '@/components/landing/HowItWorks'
import SensorEcosystem from '@/components/landing/SensorEcosystem'
import AIIntelligence from '@/components/landing/AIIntelligence'
import CinematicShowcase from '@/components/landing/CinematicShowcase'
import DigitalTwinPreview from '@/components/landing/DigitalTwinPreview'
import DashboardPreview from '@/components/landing/DashboardPreview'
import EconomicBenefits from '@/components/landing/EconomicBenefits'
import Pricing from '@/components/landing/Pricing'
import Testimonials from '@/components/landing/Testimonials'
import FAQ from '@/components/landing/FAQ'

function CTABand() {
  return (
    <section className="relative py-24">
      <div className="shell">
        <div className="glass grain relative overflow-hidden rounded-[2rem] px-8 py-16 text-center md:px-16">
          <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(60%_120%_at_50%_0%,rgba(52,231,255,0.16),transparent)]" />
          <div className="pointer-events-none absolute inset-x-0 bottom-0 opacity-50">
            <VitalWave tone="vital" intensity={0.22} height={80} />
          </div>
          <Reveal>
            <p className="eyebrow mb-5">Ready when your herd is</p>
            <h2 className="mx-auto max-w-2xl font-display text-[clamp(2rem,4.5vw,3.4rem)] font-semibold leading-[1.02] text-bone">
              Give every animal a voice{' '}
              <span className="text-signal-grad">before it needs one.</span>
            </h2>
            <p className="mx-auto mt-5 max-w-md text-[15px] text-muted">
              Book a 20-minute demo. We'll model your barn and show you the alert
              you'd have gotten last season.
            </p>
            <div className="mt-8 flex flex-wrap justify-center gap-3">
              <Link to="/demo" className="btn-primary group">
                Request a demo
                <ArrowUpRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
              </Link>
              <Link to="/dashboard" className="btn-ghost">
                Explore the console
              </Link>
            </div>
          </Reveal>
        </div>
      </div>
    </section>
  )
}

export default function Landing() {
  return (
    <div className="relative">
      <Nav />
      <main>
        <Hero />
        <DiseaseChallenge />
        <HowItWorks />
        <SensorEcosystem />
        <AIIntelligence />
        <CinematicShowcase />
        <DigitalTwinPreview />
        <DashboardPreview />
        <EconomicBenefits />
        <Pricing />
        <Testimonials />
        <FAQ />
        <CTABand />
      </main>
      <Footer />
    </div>
  )
}
