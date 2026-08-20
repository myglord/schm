import { useEffect, useRef, useState } from 'react'
import { BrainCircuit, Sparkles, Send, Cpu, Gauge, FlaskConical, User } from 'lucide-react'
import { api } from '@/lib/api'
import { useApi } from '@/lib/useApi'
import { cx } from '@/lib/utils'
import { BAND_META, type RiskBand } from '@/lib/telemetry'
import Architecture from '@/components/schmf/Architecture'
import Evaluation from '@/components/schmf/Evaluation'
import PipelineTrace from '@/components/schmf/PipelineTrace'

type ModelInfo = {
  model: {
    trained: boolean
    version: string
    source: 'model' | 'heuristic'
    trainedAt?: string
    features?: string[]
    threshold?: number
    metrics?: Record<string, number>
  }
}

type Contribution = { feature: string; value: number; contribution: number }
type Prediction = {
  classification: { label: string; probability: number; source: string; modelVersion: string }
  anomaly: number
  clinicalRisk: number
  band: RiskBand
  environment: { thi: number; heatStress: number; note: string }
  explanation: { source: string; baseline: number; contributions: Contribution[] }
  intelligenceLayer: { available: boolean; reason: string }
}

type AgentMsg = { role: 'user' | 'assistant'; content: string }
type AgentResp = { reply: string; tools: { tool: string }[]; suggestions: string[] }

const FEATURE_META: Record<string, { label: string; min: number; max: number; step: number; unit: string }> = {
  temp: { label: 'Temperature', min: 37, max: 42, step: 0.1, unit: '°C' },
  heart: { label: 'Heart rate', min: 45, max: 120, step: 1, unit: 'bpm' },
  resp: { label: 'Respiration', min: 15, max: 60, step: 1, unit: '/min' },
  rumination: { label: 'Rumination', min: 0, max: 55, step: 1, unit: 'min/hr' },
}

type Tab = 'framework' | 'evaluation' | 'trace' | 'sandbox'

const TABS: Array<{ id: Tab; label: string; blurb: string }> = [
  { id: 'framework', label: 'Framework', blurb: 'The five layers, live from the server' },
  { id: 'evaluation', label: 'Evaluation', blurb: 'Detection delay and false-alarm rate' },
  { id: 'trace', label: 'Pipeline trace', blurb: 'Audit one animal end to end' },
  { id: 'sandbox', label: 'Sandbox & copilot', blurb: 'What-if scoring and the herd agent' },
]

export default function AILab() {
  const { data: model } = useApi<ModelInfo>('/ai/model')
  const { data: herd } = useApi<{ animals: Array<{ id: string; risk: number }> }>('/animals')
  const [tab, setTab] = useState<Tab>('framework')

  // Offer the highest-risk animals first in the trace picker — those are the
  // ones whose score someone will actually want to interrogate.
  const traceIds = (herd?.animals ?? [])
    .slice()
    .sort((a, b) => b.risk - a.risk)
    .map((a) => a.id)

  return (
    <div className="space-y-5">
      <div>
        <p className="eyebrow mb-2">AI Lab</p>
        <h1 className="font-display text-2xl font-semibold text-bone">
          Smart Cattle Health Monitoring Framework
        </h1>
        <p className="mt-1 max-w-2xl text-sm text-muted">
          A multi-sensor, five-layer pipeline for preclinical foot-and-mouth disease surveillance — the
          architecture, what it measured on unseen animals, and the evidence behind any single alert.
        </p>
      </div>

      <div className="flex flex-wrap gap-1.5 border-b border-line pb-3">
        {TABS.map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            title={t.blurb}
            className={cx(
              'rounded-xl px-3.5 py-2 text-sm transition-colors',
              tab === t.id ? 'bg-signal/12 text-signal' : 'text-muted hover:text-bone',
            )}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'framework' && (
        <div className="space-y-4">
          <Architecture />
          <ModelCard info={model?.model} />
        </div>
      )}

      {tab === 'evaluation' && <Evaluation />}

      {tab === 'trace' && <PipelineTrace animalIds={traceIds} />}

      {tab === 'sandbox' && (
        <div className="grid gap-4 lg:grid-cols-2">
          <Sandbox />
          <Copilot />
        </div>
      )}
    </div>
  )
}

function ModelCard({ info }: { info?: ModelInfo['model'] }) {
  const m = info?.metrics ?? {}
  const metricPairs = Object.entries(m).slice(0, 4)
  return (
    <section className="glass rounded-2xl p-5">
      <div className="mb-4 flex items-center gap-2">
        <Cpu className="h-4 w-4 text-signal" />
        <h2 className="text-sm font-medium text-bone">Deployed model</h2>
        <span
          className={cx(
            'ml-auto rounded-full px-2.5 py-1 font-mono text-[10px] uppercase',
            info?.trained ? 'bg-vital/10 text-vital' : 'bg-amber/10 text-amber',
          )}
        >
          {info?.trained ? 'Trained · live' : 'Heuristic fallback'}
        </span>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Fact label="Version" value={info?.version ?? '—'} />
        <Fact label="Type" value="Logistic regression" />
        <Fact label="Features" value={(info?.features ?? []).join(', ') || '—'} />
        <Fact label="Threshold" value={info?.threshold != null ? String(info.threshold) : '—'} />
        {metricPairs.map(([k, v]) => (
          <Fact key={k} label={k} value={typeof v === 'number' ? v.toFixed(3) : String(v)} accent />
        ))}
      </div>
    </section>
  )
}

function Fact({ label, value, accent }: { label: string; value: string; accent?: boolean }) {
  return (
    <div className="rounded-xl border border-line bg-white/[0.02] p-3">
      <p className="font-mono text-[9px] uppercase tracking-wide text-muted">{label}</p>
      <p className={cx('mt-1 font-display text-sm font-semibold', accent ? 'text-signal' : 'text-bone')}>{value}</p>
    </div>
  )
}

function Sandbox() {
  const [vals, setVals] = useState({ temp: 40.4, heart: 88, resp: 40, rumination: 13 })
  const [pred, setPred] = useState<Prediction | null>(null)
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    let live = true
    setLoading(true)
    const id = setTimeout(() => {
      api
        .post<Prediction>('/ai/predict', vals)
        .then((p) => live && setPred(p))
        .finally(() => live && setLoading(false))
    }, 180)
    return () => {
      live = false
      clearTimeout(id)
    }
  }, [vals])

  const prob = pred ? pred.classification.probability : 0
  const pct = Math.round(prob * 100)
  const atRisk = pred?.classification.label === 'at_risk'
  const maxContrib = pred ? Math.max(...pred.explanation.contributions.map((c) => Math.abs(c.contribution)), 0.001) : 1

  return (
    <section className="glass rounded-2xl p-5">
      <div className="mb-4 flex items-center gap-2">
        <FlaskConical className="h-4 w-4 text-signal" />
        <h2 className="text-sm font-medium text-bone">Risk sandbox</h2>
        <span className="ml-auto font-mono text-[10px] text-muted">live inference</span>
      </div>

      {/* probability gauge */}
      <div className="mb-4 rounded-xl border border-line bg-white/[0.02] p-4">
        <div className="flex items-end justify-between">
          <div>
            <p className="font-mono text-[10px] uppercase tracking-wide text-muted">P(at-risk)</p>
            <p className={cx('font-display text-4xl font-semibold tabular-nums', atRisk ? 'text-alert' : 'text-vital')}>
              {pct}%
            </p>
          </div>
          <div className="text-right">
            <span
              className={cx(
                'rounded-full px-2.5 py-1 font-mono text-[10px] uppercase',
                atRisk ? 'bg-alert/10 text-alert' : 'bg-vital/10 text-vital',
              )}
            >
              {pred?.classification.label ?? '…'}
            </span>
            <p className="mt-1 font-mono text-[10px] text-muted">anomaly {pred?.anomaly ?? '—'}</p>
          </div>
        </div>
        <div className="mt-3 h-2 overflow-hidden rounded-full bg-white/[0.05]">
          <div
            className={cx('h-full rounded-full transition-all duration-300', atRisk ? 'bg-alert' : 'bg-vital')}
            style={{ width: `${pct}%` }}
          />
        </div>
      </div>

      {/* sliders */}
      <div className="space-y-3">
        {(Object.keys(FEATURE_META) as Array<keyof typeof vals>).map((k) => {
          const meta = FEATURE_META[k]
          return (
            <div key={k}>
              <div className="mb-1 flex items-center justify-between">
                <label className="text-xs text-muted">{meta.label}</label>
                <span className="font-mono text-xs text-bone">
                  {vals[k]} {meta.unit}
                </span>
              </div>
              <input
                type="range"
                min={meta.min}
                max={meta.max}
                step={meta.step}
                value={vals[k]}
                onChange={(e) => setVals((v) => ({ ...v, [k]: Number(e.target.value) }))}
                className="w-full accent-signal"
              />
            </div>
          )
        })}
      </div>

      {/* SHAP-style contributions */}
      <div className="mt-4 border-t border-line pt-4">
        <p className="mb-2 flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-wide text-muted">
          <Gauge className="h-3 w-3" /> Feature contributions {loading && <span className="text-signal">· updating</span>}
        </p>
        <div className="space-y-1.5">
          {pred?.explanation.contributions.map((c) => {
            const w = (Math.abs(c.contribution) / maxContrib) * 100
            const pos = c.contribution >= 0
            return (
              <div key={c.feature} className="flex items-center gap-2">
                <span className="w-20 shrink-0 font-mono text-[11px] text-muted">{c.feature}</span>
                <div className="relative flex h-4 flex-1 items-center">
                  <div className="absolute left-1/2 h-full w-px bg-line" />
                  <div
                    className={cx('absolute h-2.5 rounded-sm', pos ? 'bg-alert/70' : 'bg-vital/70')}
                    style={{ width: `${w / 2}%`, [pos ? 'left' : 'right']: '50%' } as React.CSSProperties}
                  />
                </div>
                <span className={cx('w-14 shrink-0 text-right font-mono text-[11px]', pos ? 'text-alert' : 'text-vital')}>
                  {c.contribution > 0 ? '+' : ''}
                  {c.contribution}
                </span>
              </div>
            )
          })}
        </div>
        <p className="mt-2 font-mono text-[9px] text-muted">
          Red pushes toward FMD risk · green toward healthy · centre line = model baseline
        </p>
      </div>
    </section>
  )
}

const STARTERS = ['How is the herd doing?', 'Who needs attention?', 'What’s the economic impact?']

function Copilot() {
  const [msgs, setMsgs] = useState<AgentMsg[]>([
    { role: 'assistant', content: "I'm your herd copilot. Ask me about herd status, any animal, risk forecasts, alerts, or economic impact." },
  ])
  const [input, setInput] = useState('')
  const [thinking, setThinking] = useState(false)
  const [suggestions, setSuggestions] = useState<string[]>(STARTERS)
  const scrollRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' })
  }, [msgs, thinking])

  async function send(text: string) {
    const q = text.trim()
    if (!q || thinking) return
    const next = [...msgs, { role: 'user' as const, content: q }]
    setMsgs(next)
    setInput('')
    setThinking(true)
    try {
      const res = await api.post<AgentResp>('/ai/agent', {
        messages: next.filter((m) => m.role === 'user' || m.role === 'assistant').slice(-10),
      })
      setMsgs((m) => [...m, { role: 'assistant', content: res.reply }])
      setSuggestions(res.suggestions?.length ? res.suggestions : STARTERS)
    } catch {
      setMsgs((m) => [...m, { role: 'assistant', content: 'Sorry — I could not reach the herd data just now.' }])
    } finally {
      setThinking(false)
    }
  }

  return (
    <section className="glass flex flex-col rounded-2xl p-5" style={{ minHeight: 520 }}>
      <div className="mb-3 flex items-center gap-2">
        <BrainCircuit className="h-4 w-4 text-signal" />
        <h2 className="text-sm font-medium text-bone">Herd Copilot</h2>
        <span className="ml-auto flex items-center gap-1 font-mono text-[10px] text-vital">
          <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-vital" /> grounded agent
        </span>
      </div>

      <div ref={scrollRef} className="flex-1 space-y-3 overflow-y-auto pr-1">
        {msgs.map((m, i) => (
          <Bubble key={i} role={m.role} content={m.content} />
        ))}
        {thinking && (
          <div className="flex items-center gap-2 text-muted">
            <span className="grid h-7 w-7 place-items-center rounded-full bg-signal/15">
              <Sparkles className="h-3.5 w-3.5 text-signal" />
            </span>
            <span className="flex gap-1">
              <Dot /> <Dot /> <Dot />
            </span>
          </div>
        )}
      </div>

      <div className="mt-3 flex flex-wrap gap-1.5">
        {suggestions.map((s) => (
          <button
            key={s}
            onClick={() => send(s)}
            className="rounded-full border border-line px-2.5 py-1 font-mono text-[10px] text-muted transition-colors hover:border-signal/50 hover:text-bone"
          >
            {s}
          </button>
        ))}
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault()
          send(input)
        }}
        className="mt-3 flex items-center gap-2"
      >
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Ask about the herd…"
          className="flex-1 rounded-xl border border-line bg-white/[0.02] px-3.5 py-2.5 text-sm text-bone placeholder:text-muted/60 focus:border-signal/50 focus:outline-none"
        />
        <button
          type="submit"
          disabled={thinking || !input.trim()}
          className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-signal/15 text-signal transition-colors hover:bg-signal/25 disabled:opacity-40"
          aria-label="Send"
        >
          <Send className="h-4 w-4" />
        </button>
      </form>
    </section>
  )
}

function Bubble({ role, content }: { role: 'user' | 'assistant'; content: string }) {
  const isUser = role === 'user'
  return (
    <div className={cx('flex gap-2.5', isUser && 'flex-row-reverse')}>
      <span
        className={cx(
          'grid h-7 w-7 shrink-0 place-items-center rounded-full',
          isUser ? 'bg-white/[0.06] text-muted' : 'bg-signal/15 text-signal',
        )}
      >
        {isUser ? <User className="h-3.5 w-3.5" /> : <Sparkles className="h-3.5 w-3.5" />}
      </span>
      <div
        className={cx(
          'max-w-[85%] rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed',
          isUser ? 'bg-signal/10 text-bone' : 'border border-line bg-white/[0.02] text-bone/90',
        )}
      >
        {renderMarkdown(content)}
      </div>
    </div>
  )
}

/** Minimal inline **bold** renderer (the agent emits light markdown). */
function renderMarkdown(text: string) {
  return text.split('\n\n').map((para, i) => (
    <p key={i} className={i > 0 ? 'mt-2' : ''}>
      {para.split(/(\*\*[^*]+\*\*)/g).map((chunk, j) =>
        chunk.startsWith('**') && chunk.endsWith('**') ? (
          <strong key={j} className="font-semibold text-bone">
            {chunk.slice(2, -2)}
          </strong>
        ) : (
          <span key={j}>{chunk}</span>
        ),
      )}
    </p>
  ))
}

function Dot() {
  return <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-signal [animation-delay:0ms]" />
}
