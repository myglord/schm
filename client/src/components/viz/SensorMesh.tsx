import { useEffect, useRef } from 'react'

type Node = {
  x: number
  y: number
  vx: number
  vy: number
  r: number
  hot: boolean
}

/**
 * Ambient hero field: drifting sensor nodes wired into a shifting mesh (the herd
 * network learning in real time). One node pulses "hot" — a flagged animal.
 * Pointer parallax nudges the field. Pure canvas for 60fps.
 */
export default function SensorMesh({ className }: { className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = ref.current!
    const ctx = canvas.getContext('2d')!
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const dpr = Math.min(window.devicePixelRatio || 1, 2)

    let w = 0
    let h = 0
    let nodes: Node[] = []
    const mouse = { x: 0, y: 0, tx: 0, ty: 0 }

    const build = () => {
      const rect = canvas.getBoundingClientRect()
      w = rect.width
      h = rect.height
      canvas.width = w * dpr
      canvas.height = h * dpr
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      const count = Math.round((w * h) / 22000)
      nodes = Array.from({ length: Math.min(90, Math.max(28, count)) }, (_, i) => ({
        x: Math.random() * w,
        y: Math.random() * h,
        vx: (Math.random() - 0.5) * 0.18,
        vy: (Math.random() - 0.5) * 0.18,
        r: Math.random() * 1.6 + 0.6,
        hot: i === 3,
      }))
    }
    build()
    const ro = new ResizeObserver(build)
    ro.observe(canvas)

    const onMove = (e: PointerEvent) => {
      const rect = canvas.getBoundingClientRect()
      mouse.tx = (e.clientX - rect.left - w / 2) / w
      mouse.ty = (e.clientY - rect.top - h / 2) / h
    }
    window.addEventListener('pointermove', onMove)

    let raf = 0
    let tick = 0
    const render = () => {
      tick++
      mouse.x += (mouse.tx - mouse.x) * 0.05
      mouse.y += (mouse.ty - mouse.y) * 0.05
      ctx.clearRect(0, 0, w, h)
      const ox = mouse.x * 26
      const oy = mouse.y * 26

      // links
      for (let i = 0; i < nodes.length; i++) {
        const a = nodes[i]
        for (let j = i + 1; j < nodes.length; j++) {
          const b = nodes[j]
          const dx = a.x - b.x
          const dy = a.y - b.y
          const d2 = dx * dx + dy * dy
          if (d2 < 148 * 148) {
            const alpha = (1 - Math.sqrt(d2) / 148) * 0.5
            ctx.strokeStyle = `rgba(52,231,255,${alpha * 0.32})`
            ctx.lineWidth = 0.7
            ctx.beginPath()
            ctx.moveTo(a.x + ox, a.y + oy)
            ctx.lineTo(b.x + ox, b.y + oy)
            ctx.stroke()
          }
        }
      }

      // nodes
      for (const n of nodes) {
        if (!reduce) {
          n.x += n.vx
          n.y += n.vy
          if (n.x < 0 || n.x > w) n.vx *= -1
          if (n.y < 0 || n.y > h) n.vy *= -1
        }
        if (n.hot) {
          const pulse = (Math.sin(tick * 0.06) + 1) / 2
          ctx.fillStyle = `rgba(255,92,78,${0.6 + pulse * 0.4})`
          ctx.shadowColor = '#FF5C4E'
          ctx.shadowBlur = 16 + pulse * 14
          ctx.beginPath()
          ctx.arc(n.x + ox, n.y + oy, n.r + 1.6, 0, Math.PI * 2)
          ctx.fill()
          ctx.shadowBlur = 0
        } else {
          ctx.fillStyle = 'rgba(125,240,255,0.75)'
          ctx.beginPath()
          ctx.arc(n.x + ox, n.y + oy, n.r, 0, Math.PI * 2)
          ctx.fill()
        }
      }
      raf = requestAnimationFrame(render)
    }
    render()

    return () => {
      cancelAnimationFrame(raf)
      ro.disconnect()
      window.removeEventListener('pointermove', onMove)
    }
  }, [])

  return <canvas ref={ref} className={className} aria-hidden="true" />
}
