import { motion } from 'framer-motion'
import {
  Thermometer,
  HeartPulse,
  Wind,
  Activity,
  MapPin,
  Droplets,
  FlaskConical,
  BatteryCharging,
} from 'lucide-react'
import Reveal from '@/components/common/Reveal'
import SectionHead from '@/components/common/SectionHead'

const SENSORS = [
  { icon: Thermometer, label: 'Core temp', unit: '±0.05°C', tone: 'signal' },
  { icon: HeartPulse, label: 'Heart rate', unit: 'PPG', tone: 'vital' },
  { icon: Wind, label: 'Respiration', unit: 'IMU-derived', tone: 'signal' },
  { icon: Activity, label: 'Rumination', unit: 'jaw-motion', tone: 'vital' },
  { icon: MapPin, label: 'GPS + geofence', unit: '3 m', tone: 'signal' },
  { icon: Droplets, label: 'Barn humidity', unit: 'RH %', tone: 'vital' },
  { icon: FlaskConical, label: 'Ammonia', unit: 'ppm', tone: 'signal' },
  { icon: BatteryCharging, label: 'Tag health', unit: 'battery · RSSI', tone: 'vital' },
]

export default function SensorEcosystem() {
  return (
    <section id="sensors" className="relative py-28">
      <div className="shell">
        <div className="grid items-center gap-14 lg:grid-cols-[0.9fr_1.1fr]">
          <div>
            <SectionHead
              index="03"
              eyebrow="Sensor ecosystem"
              title={
                <>
                  Eleven signals. <br />
                  One animal. <span className="text-signal-grad">One truth.</span>
                </>
              }
              intro="No single reading catches FMD. A fever could be heat stress; a quiet cow could just be resting. SCHM only raises an alarm when the whole body — and the barn around it — tells the same story."
            />
            <Reveal delay={0.1}>
              <div className="mt-8 grid grid-cols-2 gap-3 sm:grid-cols-2">
                {SENSORS.map((s, i) => (
                  <motion.div
                    key={s.label}
                    initial={{ opacity: 0, y: 14 }}
                    whileInView={{ opacity: 1, y: 0 }}
                    viewport={{ once: true }}
                    transition={{ delay: i * 0.05 }}
                    whileHover={{ x: 3 }}
                    className="glass flex items-center gap-3 rounded-xl px-3.5 py-3"
                  >
                    <span
                      className={
                        'grid h-9 w-9 shrink-0 place-items-center rounded-lg ' +
                        (s.tone === 'vital'
                          ? 'bg-vital/10 text-vital ring-1 ring-vital/20'
                          : 'bg-signal/10 text-signal ring-1 ring-signal/20')
                      }
                    >
                      <s.icon className="h-4 w-4" />
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-bone">
                        {s.label}
                      </p>
                      <p className="font-mono text-[10px] uppercase tracking-wide text-muted">
                        {s.unit}
                      </p>
                    </div>
                  </motion.div>
                ))}
              </div>
            </Reveal>
          </div>

          <Reveal delay={0.15} className="relative">
            <div className="glass relative overflow-hidden rounded-3xl">
              <div className="relative aspect-[4/3] w-full overflow-hidden">
                <img
                  src="/media/ear-tag.webp"
                  alt="Macro photograph of the SCHM smart ear-tag biosensor with a cyan LED ring on a Holstein cow's ear"
                  className="h-full w-full object-cover"
                  loading="lazy"
                />
                <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-abyss via-transparent to-transparent" />
                {/* callout to the tag */}
                <div className="absolute left-[54%] top-[52%] h-16 w-16 -translate-x-1/2 -translate-y-1/2 rounded-full border border-signal/60">
                  <span className="absolute inset-0 animate-ping rounded-full border border-signal/40" />
                </div>
                <div className="glass absolute bottom-4 left-4 rounded-xl px-3.5 py-2.5">
                  <p className="font-mono text-[9px] uppercase tracking-[0.2em] text-muted">
                    SCHM Tag · Gen 2
                  </p>
                  <p className="font-display text-sm font-semibold text-bone">
                    6-axis IMU · PPG · thermistor
                  </p>
                </div>
              </div>
              <div className="flex items-center justify-between px-5 py-4">
                <span className="font-mono text-[11px] text-muted">
                  Tag A-2214 · 11/11 streams live
                </span>
                <span className="flex items-center gap-1.5 font-mono text-[11px] text-vital">
                  <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-vital" />
                  synced 1s ago
                </span>
              </div>
            </div>
          </Reveal>
        </div>
      </div>
    </section>
  )
}
