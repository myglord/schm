import { Radio, Filter, BrainCircuit, Siren, Antenna } from 'lucide-react'
import { useApi } from '@/lib/useApi'
import { cx } from '@/lib/utils'
import { BAND_META, BANDS, type RiskBand } from '@/lib/telemetry'

/**
 * The five-layer SCHMF architecture, rendered from what the server actually
 * reports at `/ai/architecture` rather than from a static diagram. If a
 * threshold, a feature or a fusion weight changes in the backend, this panel
 * changes with it — a diagram that can go stale is worse than no diagram.
 */

type Layer = {
  id: number
  name: string
  paper: string
  detail: string
  channels?: Record<string, string[]>
  features?: Array<{ name: string; unit: string }>
  featureWindow?: number
  sequenceLength?: number
  warmupEpochs?: number
  model?: {
    trained: boolean
    version?: string
    fusion?: { alpha: number; beta: number }
    architecture?: Record<string, number>
    note?: string
  }
  bands?: Record<string, number>
  channelsByBand?: Record<string, string[]>
  notificationChannels?: Record<string, { configured: boolean; note: string }>
  temporalIntegration?: { ewmaAlpha: number; effectiveMemoryEpochs: number }
}

const ICONS = [Radio, Antenna, Filter, BrainCircuit, Siren]

export default function Architecture() {
  const { data, loading, error } = useApi<{ layers: Layer[] }>('/ai/architecture')

  if (loading) return <Skeleton />
  if (error || !data) return <Panel><p className="text-sm text-muted">Could not load the architecture: {error}</p></Panel>

  return (
    <Panel>
      <Head
        title="SCHMF — five-layer architecture"
        sub="Live from the running server. Every constant below is read from the module that enforces it."
      />
      <ol className="mt-5 space-y-3">
        {data.layers.map((l, i) => {
          const Icon = ICONS[i] ?? Radio
          return (
            <li key={l.id} className="relative rounded-2xl border border-line bg-white/[0.02] p-4">
              <div className="flex items-start gap-3">
                <span className="mt-0.5 grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-signal/10 text-signal">
                  <Icon className="h-4.5 w-4.5" strokeWidth={1.6} />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
                    <h4 className="font-display text-[15px] font-semibold text-bone">
                      Layer {l.id} · {l.name}
                    </h4>
                    <span className="font-mono text-[10px] uppercase tracking-wider text-muted">{l.paper}</span>
                  </div>
                  <p className="mt-1 text-[13px] leading-relaxed text-muted">{l.detail}</p>
                  <LayerBody layer={l} />
                </div>
              </div>
            </li>
          )
        })}
      </ol>
    </Panel>
  )
}

function LayerBody({ layer: l }: { layer: Layer }) {
  // Dispatch on the layer id, not on which optional field happens to be set —
  // two layers can carry similarly-named payloads and duck-typing picks wrong.
  if (l.id === 1 && l.channels) {
    return (
      <div className="mt-3 grid gap-2 sm:grid-cols-3">
        {Object.entries(l.channels).map(([group, chans]) => (
          <div key={group} className="rounded-xl border border-line/70 p-2.5">
            <p className="font-mono text-[9px] uppercase tracking-wider text-signal">{group}</p>
            <p className="mt-1 font-mono text-[11px] leading-relaxed text-muted">{chans.join(' · ')}</p>
          </div>
        ))}
      </div>
    )
  }

  if (l.id === 3 && l.features) {
    return (
      <div className="mt-3">
        <p className="font-mono text-[9px] uppercase tracking-wider text-signal">
          8 engineered features · {l.featureWindow}-epoch window
        </p>
        <div className="mt-1.5 flex flex-wrap gap-1.5">
          {l.features.map((f) => (
            <span key={f.name} className="rounded-lg border border-line/70 px-2 py-1 font-mono text-[10px] text-muted">
              {f.name} <span className="text-muted/60">{f.unit}</span>
            </span>
          ))}
        </div>
      </div>
    )
  }

  if (l.id === 4 && l.model) {
    if (!l.model.trained) {
      return (
        <p className="mt-3 rounded-xl border border-amber/30 bg-amber/5 p-2.5 text-[12px] text-amber">
          {l.model.note ?? 'Model not trained yet.'}
        </p>
      )
    }
    const a = l.model.architecture ?? {}
    const f = l.model.fusion
    return (
      <div className="mt-3 space-y-2">
        <div className="rounded-xl border border-line/70 bg-ink/40 p-2.5 text-center font-mono text-[12px] text-bone">
          S<sub className="text-muted">fused</sub> = {f?.alpha}·S<sub className="text-muted">lstm</sub> + {f?.beta}·S<sub className="text-muted">iforest</sub>
        </div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <Mini label="LSTM-AE" value={`${a.seqLen}×${a.featureDim} → ${a.hidden}`} />
          <Mini label="iForest" value={`${a.isolationTrees} trees · ψ=${a.isolationSubsample}`} />
          <Mini label="Warm-up" value={`${l.warmupEpochs} epochs`} />
          <Mini label="Version" value={l.model.version ?? '—'} />
        </div>
      </div>
    )
  }

  if (l.id === 5 && l.bands) {
    return (
      <div className="mt-3 space-y-2">
        <BandLadder bands={l.bands} channelsByBand={l.channelsByBand ?? {}} />
        {l.notificationChannels && (
          <div className="flex flex-wrap gap-1.5">
            {Object.entries(l.notificationChannels).map(([name, c]) => (
              <span
                key={name}
                title={c.note}
                className={cx(
                  'rounded-lg border px-2 py-1 font-mono text-[10px]',
                  c.configured ? 'border-vital/30 bg-vital/5 text-vital' : 'border-line text-muted',
                )}
              >
                {name} · {c.configured ? 'live' : 'not configured'}
              </span>
            ))}
          </div>
        )}
        {l.temporalIntegration && (
          <p className="text-[12px] leading-relaxed text-muted">
            Banding runs on the score after temporal integration (EWMA α ={' '}
            <span className="font-mono text-bone">{l.temporalIntegration.ewmaAlpha}</span>, roughly{' '}
            <span className="font-mono text-bone">{l.temporalIntegration.effectiveMemoryEpochs}</span> epochs of memory),
            so a single odd reading decays instead of raising an alarm.
          </p>
        )}
      </div>
    )
  }

  return null
}

function BandLadder({
  bands,
  channelsByBand,
}: {
  bands: Record<string, number>
  channelsByBand: Record<string, string[]>
}) {
  return (
    <div className="overflow-hidden rounded-xl border border-line/70">
      {BANDS.map((b: RiskBand, i) => {
        const meta = BAND_META[b]
        const lo = bands[b] ?? 0
        const hi = i < BANDS.length - 1 ? (bands[BANDS[i + 1]] ?? 100) - 1 : 100
        const chans = channelsByBand[b] ?? []
        return (
          <div
            key={b}
            className={cx('flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-line/50 px-3 py-2 last:border-b-0', meta.bg)}
          >
            <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: meta.hex }} />
            <span className={cx('w-16 font-mono text-[11px] font-semibold', meta.text)}>{meta.label}</span>
            <span className="w-16 font-mono text-[11px] tabular-nums text-muted">{lo}–{hi}</span>
            <span className="flex-1 text-[12px] text-muted">{meta.action}</span>
            <span className="font-mono text-[10px] text-muted/70">
              {chans.length ? chans.join(' · ') : 'no notification'}
            </span>
          </div>
        )
      })}
    </div>
  )
}

export function Mini({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-line/70 p-2">
      <p className="font-mono text-[9px] uppercase tracking-wider text-muted">{label}</p>
      <p className="mt-0.5 truncate font-mono text-[11px] text-bone" title={value}>{value}</p>
    </div>
  )
}

export function Panel({ children }: { children: React.ReactNode }) {
  return <section className="glass rounded-2xl border border-line p-5">{children}</section>
}

export function Head({ title, sub }: { title: string; sub?: string }) {
  return (
    <div>
      <h3 className="font-display text-base font-semibold text-bone">{title}</h3>
      {sub && <p className="mt-1 text-[13px] leading-relaxed text-muted">{sub}</p>}
    </div>
  )
}

function Skeleton() {
  return (
    <Panel>
      <div className="animate-pulse space-y-3">
        <div className="h-4 w-56 rounded bg-white/5" />
        {[0, 1, 2, 3, 4].map((i) => (
          <div key={i} className="h-20 rounded-2xl bg-white/[0.03]" />
        ))}
      </div>
    </Panel>
  )
}
