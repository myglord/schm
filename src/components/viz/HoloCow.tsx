import { motion } from 'framer-motion'

type Sensor = { cx: number; cy: number; label: string; tone: string }

const SENSORS: Sensor[] = [
  { cx: 92, cy: 98, label: 'Ear · 38.6°C', tone: '#34E7FF' },
  { cx: 156, cy: 152, label: 'Heart · 62 bpm', tone: '#26E0A6' },
  { cx: 228, cy: 148, label: 'Rumen · 32 min/hr', tone: '#26E0A6' },
  { cx: 276, cy: 262, label: 'Hoof · lesion scan', tone: '#FF5C4E' },
]

/**
 * Holographic bovine digital twin — side-profile Holstein facing left, drawn as
 * a wireframe with contour scan lines, a sweeping scanner and live sensor nodes
 * at true anatomical points (ear tag, heart girth, rumen flank, hoof).
 */
const BODY =
  // muzzle → forehead → poll
  'M44 148 C42 140 44 132 50 126 L60 114 C64 108 70 104 76 103 ' +
  // ear
  'L84 101 L90 86 L100 99 ' +
  // neck → withers → back → hip
  'C112 96 126 94 140 95 C160 92 190 96 210 97 C228 96 248 92 262 93 ' +
  // rump → pin bone
  'C280 95 294 102 297 114 L298 126 ' +
  // rear leg (back edge → hoof)
  'C296 148 292 170 289 192 L286 236 L285 268 L270 268 ' +
  // rear leg front edge → belly
  'L272 226 L268 200 L252 197 ' +
  // udder hint
  'C246 206 240 208 234 200 ' +
  // belly line
  'C210 205 186 206 164 202 ' +
  // front leg (rear edge → hoof)
  'L162 234 L161 268 L146 268 ' +
  // front leg front edge → brisket
  'L147 230 L146 200 C132 194 118 186 108 176 ' +
  // dewlap → throat → jaw → close at muzzle
  'C94 168 82 162 70 160 C58 159 48 156 44 148 Z'

// far-side legs, drawn fainter for depth
const FAR_LEGS =
  'M186 203 L184 236 L183 266 M250 199 L252 232 L253 264'

// tail
const TAIL = 'M297 114 C305 120 307 140 305 162 C304 180 302 198 298 212'

export default function HoloCow({ className }: { className?: string }) {
  return (
    <div className={className}>
      <svg
        viewBox="0 0 380 320"
        className="h-full w-full overflow-visible"
        role="img"
        aria-label="Holographic digital twin of a cow with live sensor readings"
      >
        <defs>
          <linearGradient id="holo" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#7DF0FF" />
            <stop offset="0.55" stopColor="#34E7FF" />
            <stop offset="1" stopColor="#26E0A6" />
          </linearGradient>
          <clipPath id="cowclip">
            <path d={BODY} />
          </clipPath>
          <radialGradient id="cowglow" cx="50%" cy="45%" r="60%">
            <stop offset="0" stopColor="rgba(52,231,255,0.26)" />
            <stop offset="1" stopColor="rgba(52,231,255,0)" />
          </radialGradient>
        </defs>

        {/* glow bed + ground shadow */}
        <ellipse cx="180" cy="160" rx="175" ry="120" fill="url(#cowglow)" />
        <ellipse cx="190" cy="276" rx="130" ry="10" fill="rgba(52,231,255,0.08)" />

        {/* body fill + contour scan */}
        <g clipPath="url(#cowclip)">
          <rect x="0" y="0" width="380" height="320" fill="rgba(52,231,255,0.05)" />
          {Array.from({ length: 15 }).map((_, i) => (
            <line
              key={i}
              x1="30"
              x2="330"
              y1={90 + i * 13}
              y2={90 + i * 13}
              stroke="rgba(125,240,255,0.15)"
              strokeWidth="1"
            />
          ))}
          {Array.from({ length: 21 }).map((_, i) => (
            <line
              key={`v${i}`}
              y1="80"
              y2="280"
              x1={40 + i * 14}
              x2={40 + i * 14}
              stroke="rgba(125,240,255,0.07)"
              strokeWidth="1"
            />
          ))}
          <motion.rect
            x="0"
            width="380"
            height="24"
            fill="url(#holo)"
            opacity="0.22"
            initial={{ y: 86 }}
            animate={{ y: [86, 258, 86] }}
            transition={{ duration: 5.5, repeat: Infinity, ease: 'easeInOut' }}
          />
        </g>

        {/* far-side legs (depth) */}
        <path
          d={FAR_LEGS}
          fill="none"
          stroke="rgba(52,231,255,0.35)"
          strokeWidth="1.2"
          strokeLinecap="round"
        />

        {/* tail */}
        <path
          d={TAIL}
          fill="none"
          stroke="url(#holo)"
          strokeWidth="1.3"
          strokeLinecap="round"
          opacity="0.8"
        />
        {/* tail switch */}
        <circle cx="298" cy="216" r="3" fill="rgba(52,231,255,0.5)" />

        {/* main wireframe outline */}
        <path
          d={BODY}
          fill="none"
          stroke="url(#holo)"
          strokeWidth="1.7"
          strokeLinejoin="round"
          style={{ filter: 'drop-shadow(0 0 6px rgba(52,231,255,0.5))' }}
        />

        {/* face details: eye + nostril + jaw line */}
        <circle cx="64" cy="128" r="2.4" fill="#7DF0FF" />
        <circle cx="50" cy="142" r="1.4" fill="rgba(125,240,255,0.7)" />
        <path
          d="M60 114 C70 122 78 132 82 144"
          fill="none"
          stroke="rgba(125,240,255,0.35)"
          strokeWidth="1"
        />
        {/* shoulder + hip structure lines */}
        <path
          d="M140 95 C146 118 150 142 152 168 M262 93 C266 116 268 138 268 160"
          fill="none"
          stroke="rgba(125,240,255,0.28)"
          strokeWidth="1"
        />

        {/* sensor nodes */}
        {SENSORS.map((s) => (
          <g key={s.label}>
            <motion.circle
              cx={s.cx}
              cy={s.cy}
              r="10"
              fill="none"
              stroke={s.tone}
              strokeWidth="1"
              initial={{ scale: 0.6, opacity: 0.8 }}
              animate={{ scale: [0.6, 1.9], opacity: [0.8, 0] }}
              transition={{ duration: 2.4, repeat: Infinity, ease: 'easeOut' }}
              style={{ transformOrigin: `${s.cx}px ${s.cy}px` }}
            />
            <circle cx={s.cx} cy={s.cy} r="3.4" fill={s.tone} />
          </g>
        ))}
      </svg>
    </div>
  )
}
