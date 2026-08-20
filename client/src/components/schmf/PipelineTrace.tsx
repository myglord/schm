import { useState } from 'react'
import { useApi } from '@/lib/useApi'
import { cx } from '@/lib/utils'
import { BAND_META, type RiskBand } from '@/lib/telemetry'
import { Panel, Head } from './Architecture'

/**
 * The audit trail for one animal's score.
 *
 * If a vet disputes an alert, this is the answer: what the sensors said, what
 * preprocessing changed, how the eight features compare to a healthy animal,
 * and which of them the autoencoder could not reconstruct. An alert nobody can
 * interrogate is an alert people learn to ignore.
 */

type Pipeline = {
  animalId: string
  name: string
  band: RiskBand
  risk: number
  readingsReplayed: number
  layer3: {
    featureWindow: number
    totals: { imputedChannels: number; rejectedChannels: number; meanThi: number }
    features: Array<{ name: string; unit: string; value: number; healthy: number; deviation: number }> | null
  }
  layer4:
    | {
        available: true
        sLstm: number
        sIforest: number
        sFused: number
        sSustained: number
        instantRisk: number
        raw: { lstm: number; iforest: number }
        featureError: Array<{ feature: string; error: number }>
        modelVersion: string
      }
    | { available: false; reason: string }
  layer5: { band: RiskBand; risk: number; thresholds: Record<string, number> }
}

export default function PipelineTrace({ animalIds }: { animalIds: string[] }) {
  const [selected, setSelected] = useState<string | null>(animalIds[0] ?? null)
  const { data, loading, error } = useApi<Pipeline>(selected ? `/ai/animals/${selected}/pipeline` : null, [selected])

  return (
    <Panel>
      <Head
        title="Pipeline trace"
        sub="Replay all five layers over one animal's stored history — the evidence behind its band."
      />

      <div className="mt-3 flex flex-wrap gap-1.5">
        {animalIds.slice(0, 12).map((id) => (
          <button
            key={id}
            onClick={() => setSelected(id)}
            className={cx(
              'rounded-lg border px-2.5 py-1 font-mono text-[11px] transition-colors',
              selected === id ? 'border-signal/50 bg-signal/10 text-signal' : 'border-line text-muted hover:text-bone',
            )}
          >
            {id}
          </button>
        ))}
      </div>

      {loading && <div className="mt-4 h-48 animate-pulse rounded-xl bg-white/[0.03]" />}
      {error && <p className="mt-4 text-[13px] text-muted">{error}</p>}

      {data && !loading && (
        <div className="mt-4 space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            <span className="font-display text-lg font-semibold text-bone">{data.name}</span>
            <span
              className={cx('rounded-full px-2.5 py-1 font-mono text-[11px]', BAND_META[data.band].bg, BAND_META[data.band].text)}
            >
              {BAND_META[data.band].label} · {data.risk}/100
            </span>
            <span className="font-mono text-[11px] text-muted">{data.readingsReplayed} readings replayed</span>
          </div>

          {/* Layer 3 */}
          <div>
            <LayerLabel n={3} name="Preprocessing & features" />
            <div className="mb-2 flex flex-wrap gap-2 font-mono text-[11px] text-muted">
              <Chip>THI mean {data.layer3.totals.meanThi}</Chip>
              <Chip>{data.layer3.totals.imputedChannels} channels imputed</Chip>
              <Chip>{data.layer3.totals.rejectedChannels} outliers rejected</Chip>
            </div>
            {data.layer3.features ? (
              <div className="space-y-1">
                {data.layer3.features.map((f) => (
                  <FeatureBar key={f.name} f={f} />
                ))}
              </div>
            ) : (
              <p className="text-[12px] text-muted">Not enough history for a feature window yet.</p>
            )}
          </div>

          {/* Layer 4 */}
          <div>
            <LayerLabel n={4} name="Intelligence" />
            {data.layer4.available ? (
              <div className="space-y-2">
                <div className="grid gap-2 sm:grid-cols-3">
                  <Score label="S_lstm" value={data.layer4.sLstm} raw={`MSE ${data.layer4.raw.lstm}`} />
                  <Score label="S_iforest" value={data.layer4.sIforest} raw={`path ${data.layer4.raw.iforest}`} />
                  <Score label="S_fused" value={data.layer4.sFused} raw={`sustained ${data.layer4.sSustained}`} accent />
                </div>
                <p className="text-[12px] leading-relaxed text-muted">
                  Worst-reconstructed features:{' '}
                  <span className="font-mono text-bone">
                    {data.layer4.featureError.slice(0, 3).map((f) => f.feature).join(', ')}
                  </span>
                  . The autoencoder has only ever seen healthy animals, so what it cannot rebuild is what is
                  abnormal.
                </p>
              </div>
            ) : (
              <p className="rounded-xl border border-amber/30 bg-amber/5 p-2.5 text-[12px] text-amber">
                {data.layer4.reason}
              </p>
            )}
          </div>

          {/* Layer 5 */}
          <div>
            <LayerLabel n={5} name="Decision" />
            <p className="text-[12px] leading-relaxed text-muted">
              Banded at <span className="font-mono text-bone">{data.layer5.risk}</span> →{' '}
              <span className={BAND_META[data.layer5.band].text}>{BAND_META[data.layer5.band].label}</span>.{' '}
              {BAND_META[data.layer5.band].action}
            </p>
          </div>
        </div>
      )}
    </Panel>
  )
}

/**
 * A feature against its healthy reference. The bar diverges from a centre line
 * so "below normal" and "above normal" are visually distinct — rumination
 * collapsing and temperature climbing are opposite signs of the same illness,
 * and a magnitude-only bar would hide that.
 */
function FeatureBar({ f }: { f: { name: string; unit: string; value: number; healthy: number; deviation: number } }) {
  const clamped = Math.max(-100, Math.min(100, f.deviation))
  const width = Math.abs(clamped) / 2 // 100% deviation → half the track
  const notable = Math.abs(f.deviation) > 12
  return (
    <div className="flex items-center gap-2">
      <span className="w-28 shrink-0 truncate font-mono text-[11px] text-muted" title={f.name}>
        {f.name}
      </span>
      <span className="relative h-3 flex-1 overflow-hidden rounded-full bg-white/[0.04]">
        <span className="absolute left-1/2 top-0 h-full w-px bg-white/15" />
        <span
          className={cx('absolute top-0 h-full', notable ? (clamped < 0 ? 'bg-alert/70' : 'bg-amber/70') : 'bg-vital/50')}
          style={
            clamped < 0
              ? { right: '50%', width: `${width}%` }
              : { left: '50%', width: `${width}%` }
          }
        />
      </span>
      <span className="w-20 shrink-0 text-right font-mono text-[11px] tabular-nums text-bone">
        {f.value.toFixed(f.value >= 100 ? 0 : 2)}
      </span>
      <span
        className={cx(
          'w-16 shrink-0 text-right font-mono text-[11px] tabular-nums',
          notable ? 'text-alert' : 'text-muted',
        )}
      >
        {f.deviation > 0 ? '+' : ''}
        {f.deviation.toFixed(0)}%
      </span>
    </div>
  )
}

function Score({ label, value, raw, accent }: { label: string; value: number; raw: string; accent?: boolean }) {
  return (
    <div className={cx('rounded-xl border p-2.5', accent ? 'border-signal/40 bg-signal/5' : 'border-line/70')}>
      <p className="font-mono text-[9px] uppercase tracking-wider text-muted">{label}</p>
      <p className={cx('font-display text-xl font-semibold tabular-nums', accent ? 'text-signal' : 'text-bone')}>
        {value.toFixed(3)}
      </p>
      <p className="font-mono text-[10px] text-muted">{raw}</p>
    </div>
  )
}

function LayerLabel({ n, name }: { n: number; name: string }) {
  return (
    <p className="mb-1.5 font-mono text-[10px] uppercase tracking-wider text-signal">
      Layer {n} · {name}
    </p>
  )
}

function Chip({ children }: { children: React.ReactNode }) {
  return <span className="rounded-lg border border-line/70 px-2 py-0.5">{children}</span>
}
