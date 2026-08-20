import { AlertTriangle, TrendingUp } from 'lucide-react'
import { useApi } from '@/lib/useApi'
import { cx } from '@/lib/utils'
import { BAND_META, type RiskBand } from '@/lib/telemetry'
import { Panel, Head } from './Architecture'

/**
 * §IV results, exactly as `npm run evaluate` measured them.
 *
 * Nothing on this page is a target or a claim from the paper — every number is
 * read from the harness output. Where the measured result is weaker than the
 * paper's headline, it is shown as measured; a dashboard that quietly rounded
 * toward the abstract would be worse than useless to the person defending it.
 */

type VariantResult = {
  name: string
  note: string
  accuracy: number
  precision: number
  recall: number
  f1: number
  confusion: { tp: number; fp: number; tn: number; fn: number }
  detectionDelay: {
    meanLeadHours: number
    medianLeadHours: number
    p10LeadHours: number
    p90LeadHours: number
    atLeast48h: number
    atLeast72h: number
    detected: number
  }
  leadByBand: Record<string, { detected: number; medianLeadHours: number; meanLeadHours: number; atLeast48h: number; falseAlarmPerAnimal: number }>
  falseAlarm: { perAnimal: number; per100AnimalDays: number; healthyAnimalDays: number; alarmingEpochs: number }
}

type Evaluation = {
  generatedAt: string
  model: string
  cohort: { animals: number; infected: number; horizonEpochs: number; seed: number; scoredEpochs: number }
  protocol: { alertThreshold: number; sustainAlpha: number; warmupEpochs: number; detectionRule: string; epochMeaning: string }
  preprocessing: { channelsImputedPerEpoch: number; outliersRejectedPerEpoch: number; heatStressEpochShare: number }
  results: VariantResult[]
  sweep: Array<{ threshold: number; recall: number; precision: number; f1: number; falseAlarmPerAnimal: number; medianLeadHours: number }>
  compensationAblation: {
    thiRiskCorrelation: { withCompensation: number; withoutCompensation: number }
    weatherInducedInflation: { withCompensation: number; withoutCompensation: number }
  }
  caveat: string
}

const pct = (v: number) => `${(v * 100).toFixed(1)}%`

export default function Evaluation() {
  const { data, loading, error, status } = useApi<Evaluation>('/ai/evaluation')

  if (loading) {
    return (
      <Panel>
        <div className="h-40 animate-pulse rounded-xl bg-white/[0.03]" />
      </Panel>
    )
  }
  if (error || !data) {
    // 404 genuinely means "the harness has not been run". Anything else is a
    // different problem and deserves to be named, not papered over with a
    // suggestion that will not help.
    const notRunYet = status === 404
    return (
      <Panel>
        <Head title="Evaluation — §IV" />
        <p className="mt-3 rounded-xl border border-amber/30 bg-amber/5 p-3 text-[13px] text-amber">
          {notRunYet ? (
            <>
              No results yet. Run <code className="font-mono">npm run evaluate</code> in the server package to
              measure detection delay and false-alarm rate against an unseen cohort.
            </>
          ) : (
            <>
              Could not load the evaluation{status ? ` (HTTP ${status})` : ''}: {error}
            </>
          )}
        </p>
      </Panel>
    )
  }

  const primary = data.results[0]

  return (
    <div className="space-y-4">
      <Panel>
        <Head
          title="Evaluation — §IV Results"
          sub={`${data.cohort.animals} unseen animals (${data.cohort.infected} infected) × ${data.cohort.horizonEpochs} epochs · model ${data.model}`}
        />

        <div className="mt-4 grid gap-2 sm:grid-cols-4">
          <Stat label="Accuracy" value={primary.accuracy.toFixed(3)} />
          <Stat label="Precision" value={primary.precision.toFixed(3)} />
          <Stat label="Recall" value={primary.recall.toFixed(3)} />
          <Stat label="F1" value={primary.f1.toFixed(3)} accent />
        </div>

        <p className="mt-3 rounded-xl border border-line/70 bg-ink/40 p-3 text-[12px] leading-relaxed text-muted">
          <span className="text-bone">How detection is scored: </span>
          {data.protocol.detectionRule} {data.protocol.epochMeaning}
        </p>

        <div className="mt-4">
          <SubHead icon={TrendingUp} title="Early warning by band" />
          <p className="mb-2 text-[12px] text-muted">
            The four bands are an escalation ladder, not four names for one alarm. Moderate is the earliest
            actionable warning; Critical is the last.
          </p>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[520px] text-left">
              <thead>
                <tr className="font-mono text-[10px] uppercase tracking-wider text-muted">
                  <th className="pb-2 pr-3 font-normal">Band</th>
                  <th className="pb-2 pr-3 text-right font-normal">Median lead</th>
                  <th className="pb-2 pr-3 text-right font-normal">Mean lead</th>
                  <th className="pb-2 pr-3 text-right font-normal">≥48 h</th>
                  <th className="pb-2 text-right font-normal">False alarms</th>
                </tr>
              </thead>
              <tbody>
                {(['moderate', 'high', 'critical'] as RiskBand[]).map((b) => {
                  const row = primary.leadByBand[b]
                  if (!row) return null
                  const meta = BAND_META[b]
                  return (
                    <tr key={b} className="border-t border-line/50">
                      <td className="py-2 pr-3">
                        <span className="flex items-center gap-2">
                          <span className="h-2 w-2 rounded-full" style={{ background: meta.hex }} />
                          <span className={cx('font-mono text-[12px]', meta.text)}>{meta.label}</span>
                        </span>
                      </td>
                      <td className="py-2 pr-3 text-right font-mono text-[12px] tabular-nums text-bone">
                        {row.medianLeadHours} h
                      </td>
                      <td className="py-2 pr-3 text-right font-mono text-[12px] tabular-nums text-muted">
                        {row.meanLeadHours} h
                      </td>
                      <td className="py-2 pr-3 text-right font-mono text-[12px] tabular-nums text-muted">
                        {pct(row.atLeast48h)}
                      </td>
                      <td className="py-2 text-right font-mono text-[12px] tabular-nums text-muted">
                        {pct(row.falseAlarmPerAnimal)}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>
      </Panel>

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel>
          <SubHead title="Ablations" />
          <p className="mb-3 text-[12px] leading-relaxed text-muted">
            Every component measured against its own absence, on the same cohort.
          </p>
          <div className="space-y-2">
            {data.results.map((r, i) => (
              <div
                key={r.name}
                className={cx(
                  'rounded-xl border p-3',
                  i === 0 ? 'border-signal/40 bg-signal/5' : 'border-line/70',
                )}
              >
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className={cx('font-mono text-[12px]', i === 0 ? 'text-signal' : 'text-bone')}>{r.name}</span>
                  <span className="font-mono text-[11px] tabular-nums text-muted">
                    F1 <span className="text-bone">{r.f1.toFixed(3)}</span> · lead{' '}
                    <span className="text-bone">{r.detectionDelay.medianLeadHours}h</span> · FA{' '}
                    <span className="text-bone">{pct(r.falseAlarm.perAnimal)}</span>
                  </span>
                </div>
                <p className="mt-1 text-[11.5px] leading-relaxed text-muted">{r.note}</p>
              </div>
            ))}
          </div>
        </Panel>

        <Panel>
          <SubHead title="Environmental compensation" />
          <p className="mb-3 text-[12px] leading-relaxed text-muted">
            A healthy animal on a hot afternoon must not read as a fever. Measured on healthy animals only,
            over {(data.preprocessing.heatStressEpochShare * 100).toFixed(0)}% of epochs above the heat-stress
            threshold.
          </p>
          <Compare
            label="Risk correlated with THI"
            withV={data.compensationAblation.thiRiskCorrelation.withCompensation.toFixed(3)}
            withoutV={data.compensationAblation.thiRiskCorrelation.withoutCompensation.toFixed(3)}
          />
          <Compare
            label="Weather-induced risk inflation"
            withV={data.compensationAblation.weatherInducedInflation.withCompensation.toFixed(2)}
            withoutV={data.compensationAblation.weatherInducedInflation.withoutCompensation.toFixed(2)}
          />
          <div className="mt-3 grid grid-cols-3 gap-2">
            <Stat label="Imputed / epoch" value={data.preprocessing.channelsImputedPerEpoch.toFixed(2)} small />
            <Stat label="Rejected / epoch" value={data.preprocessing.outliersRejectedPerEpoch.toFixed(3)} small />
            <Stat label="Scored epochs" value={data.cohort.scoredEpochs.toLocaleString()} small />
          </div>
        </Panel>
      </div>

      <Panel>
        <SubHead title="Operating point" />
        <p className="mb-3 text-[12px] leading-relaxed text-muted">
          Recall, precision and lead time as the alert threshold moves. The deployed threshold is{' '}
          <span className="font-mono text-bone">{data.protocol.alertThreshold}</span>.
        </p>
        <Sweep sweep={data.sweep} chosen={data.protocol.alertThreshold} />
      </Panel>

      <div className="flex items-start gap-3 rounded-2xl border border-amber/30 bg-amber/5 p-4">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber" strokeWidth={1.8} />
        <p className="text-[12px] leading-relaxed text-amber/90">{data.caveat}</p>
      </div>
    </div>
  )
}

function Sweep({
  sweep,
  chosen,
}: {
  sweep: Evaluation['sweep']
  chosen: number
}) {
  const maxLead = Math.max(...sweep.map((s) => s.medianLeadHours), 1)
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[480px] text-left">
        <thead>
          <tr className="font-mono text-[10px] uppercase tracking-wider text-muted">
            <th className="pb-2 pr-3 font-normal">Threshold</th>
            <th className="pb-2 pr-3 text-right font-normal">Recall</th>
            <th className="pb-2 pr-3 text-right font-normal">Precision</th>
            <th className="pb-2 pr-3 text-right font-normal">False alarms</th>
            <th className="pb-2 font-normal">Median lead</th>
          </tr>
        </thead>
        <tbody>
          {sweep.map((s) => (
            <tr
              key={s.threshold}
              className={cx('border-t border-line/50', s.threshold === chosen && 'bg-signal/5')}
            >
              <td className={cx('py-1.5 pr-3 font-mono text-[12px] tabular-nums', s.threshold === chosen ? 'text-signal' : 'text-muted')}>
                {s.threshold}
                {s.threshold === chosen && ' ←'}
              </td>
              <td className="py-1.5 pr-3 text-right font-mono text-[12px] tabular-nums text-bone">{s.recall.toFixed(2)}</td>
              <td className="py-1.5 pr-3 text-right font-mono text-[12px] tabular-nums text-bone">{s.precision.toFixed(2)}</td>
              <td className="py-1.5 pr-3 text-right font-mono text-[12px] tabular-nums text-muted">
                {pct(s.falseAlarmPerAnimal)}
              </td>
              <td className="py-1.5">
                <span className="flex items-center gap-2">
                  <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/5">
                    <span
                      className="block h-full rounded-full bg-signal/70"
                      style={{ width: `${(s.medianLeadHours / maxLead) * 100}%` }}
                    />
                  </span>
                  <span className="w-12 shrink-0 text-right font-mono text-[11px] tabular-nums text-muted">
                    {s.medianLeadHours}h
                  </span>
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function Compare({ label, withV, withoutV }: { label: string; withV: string; withoutV: string }) {
  return (
    <div className="mb-2 rounded-xl border border-line/70 p-3">
      <p className="text-[12px] text-muted">{label}</p>
      <div className="mt-1.5 flex items-baseline gap-4">
        <span className="font-mono text-[13px] text-vital">
          {withV} <span className="text-[10px] text-muted">with</span>
        </span>
        <span className="font-mono text-[13px] text-alert">
          {withoutV} <span className="text-[10px] text-muted">without</span>
        </span>
      </div>
    </div>
  )
}

function Stat({ label, value, accent, small }: { label: string; value: string; accent?: boolean; small?: boolean }) {
  return (
    <div className="rounded-xl border border-line/70 p-2.5">
      <p className="font-mono text-[9px] uppercase tracking-wider text-muted">{label}</p>
      <p className={cx(small ? 'text-sm' : 'font-display text-xl', 'mt-0.5 font-semibold tabular-nums', accent ? 'text-signal' : 'text-bone')}>
        {value}
      </p>
    </div>
  )
}

function SubHead({ title, icon: Icon }: { title: string; icon?: typeof TrendingUp }) {
  return (
    <h4 className="mb-1 flex items-center gap-2 font-display text-[14px] font-semibold text-bone">
      {Icon && <Icon className="h-4 w-4 text-signal" strokeWidth={1.8} />}
      {title}
    </h4>
  )
}
