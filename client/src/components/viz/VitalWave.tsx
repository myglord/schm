import { useEffect, useRef } from 'react'

type Tone = 'signal' | 'vital' | 'alert'

const TONES: Record<Tone, string> = {
  signal: '#34E7FF',
  vital: '#26E0A6',
  alert: '#FF5C4E',
}

/**
 * The SCHM signature: a continuous biosignal trace. It scrolls left, drawing an
 * ECG-like heartbeat whose spike sharpness + rate encode the section's "health".
 * `intensity` 0..1 raises the rate and jitter (used to show a herd under stress).
 */
export default function VitalWave({
  tone = 'signal',
  intensity = 0.25,
  height = 120,
  className,
  strokeWidth = 2,
}: {
  tone?: Tone
  intensity?: number
  height?: number
  className?: string
  strokeWidth?: number
}) {
  const ref = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = ref.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')!
    const color = TONES[tone]
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches

    let raf = 0
    let w = 0
    let h = 0
    const dpr = Math.min(window.devicePixelRatio || 1, 2)

    const resize = () => {
      const rect = canvas.getBoundingClientRect()
      w = rect.width
      h = rect.height
      canvas.width = w * dpr
      canvas.height = h * dpr
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    }
    resize()
    const ro = new ResizeObserver(resize)
    ro.observe(canvas)

    // Precompute one heartbeat template over a period, then scroll a phase.
    const beat = (x: number) => {
      // x in 0..1 across one beat; returns amplitude -1..1
      const p = x % 1
      if (p < 0.12) return Math.sin((p / 0.12) * Math.PI) * 0.12 // P wave
      if (p < 0.2) return 0
      if (p < 0.23) return -0.18 // Q
      if (p < 0.26) return 1 // R spike
      if (p < 0.3) return -0.42 // S
      if (p < 0.45) return 0
      if (p < 0.62) return Math.sin(((p - 0.45) / 0.17) * Math.PI) * 0.28 // T wave
      return 0
    }

    let phase = 0
    const beatsAcross = 2.2 + intensity * 1.6

    const render = () => {
      ctx.clearRect(0, 0, w, h)
      const mid = h * 0.55
      const amp = h * 0.34

      // faint baseline grid
      ctx.globalAlpha = 0.5
      ctx.strokeStyle = 'rgba(139,164,190,0.08)'
      ctx.lineWidth = 1
      ctx.beginPath()
      ctx.moveTo(0, mid)
      ctx.lineTo(w, mid)
      ctx.stroke()
      ctx.globalAlpha = 1

      // glow trace
      ctx.lineJoin = 'round'
      ctx.lineCap = 'round'
      ctx.shadowColor = color
      ctx.shadowBlur = 14
      ctx.strokeStyle = color
      ctx.lineWidth = strokeWidth
      ctx.beginPath()
      const steps = Math.max(120, Math.floor(w))
      for (let i = 0; i <= steps; i++) {
        const px = (i / steps) * w
        const beatX = (i / steps) * beatsAcross + phase
        const jitter =
          intensity > 0.02 ? (Math.sin(beatX * 40) * intensity * 0.05) : 0
        const y = mid - (beat(beatX) + jitter) * amp
        if (i === 0) ctx.moveTo(px, y)
        else ctx.lineTo(px, y)
      }
      ctx.stroke()
      ctx.shadowBlur = 0

      // leading dot
      const headBeat = beatsAcross + phase
      const headY = mid - beat(headBeat) * amp
      ctx.fillStyle = color
      ctx.beginPath()
      ctx.arc(w - 1, headY, strokeWidth + 1.5, 0, Math.PI * 2)
      ctx.fill()

      if (!reduce) {
        phase += 0.006 + intensity * 0.01
        raf = requestAnimationFrame(render)
      }
    }
    render()

    return () => {
      cancelAnimationFrame(raf)
      ro.disconnect()
    }
  }, [tone, intensity, strokeWidth])

  return (
    <canvas
      ref={ref}
      className={className}
      style={{ width: '100%', height, display: 'block' }}
      aria-hidden="true"
    />
  )
}
