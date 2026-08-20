import { useState } from 'react'
import { FileBarChart, Download, Plus, Loader2, TrendingUp, ShieldAlert, IndianRupee } from 'lucide-react'
import { api } from '@/lib/api'
import { useApi } from '@/lib/useApi'
import { cx, inr } from '@/lib/utils'
import { BAND_THRESHOLDS } from '@/lib/telemetry'

type ReportKind = 'weekly' | 'monthly' | 'health' | 'disease' | 'economic'
type ReportRow = { id: string; kind: ReportKind; title: string; periodStart: string; periodEnd: string; createdAt: string }
type ReportFull = ReportRow & {
  payload: {
    summary: {
      herdSize: number
      avgRisk: number
      avgTemp: number | null
      criticalRisk: number
      highRisk: number
      moderateRisk: number
      alertsInPeriod: number
    }
    disease?: { fmdSuspected: number; isolationRecommended: number; vaccinationDue: number }
    economic?: { currency: string; herdValue: number; estimatedLossAvoided: number; subscriptionRoiMultiple: number }
  }
}

const KINDS: { id: ReportKind; label: string; days: number }[] = [
  { id: 'weekly', label: 'Weekly', days: 7 },
  { id: 'monthly', label: 'Monthly', days: 30 },
  { id: 'health', label: 'Health', days: 14 },
  { id: 'disease', label: 'Disease surveillance', days: 14 },
  { id: 'economic', label: 'Economic impact', days: 30 },
]

export default function Reports() {
  const { data, loading, reload } = useApi<{ reports: ReportRow[] }>('/reports')
  const [kind, setKind] = useState<ReportKind>('weekly')
  const [busy, setBusy] = useState(false)
  const [selected, setSelected] = useState<ReportFull | null>(null)

  async function generate() {
    setBusy(true)
    try {
      const days = KINDS.find((k) => k.id === kind)?.days ?? 7
      const { report } = await api.post<{ report: ReportFull }>('/reports/generate', { kind, days })
      setSelected(report)
      reload()
    } finally {
      setBusy(false)
    }
  }

  async function open(id: string) {
    const { report } = await api.get<{ report: ReportFull }>(`/reports/${id}`)
    setSelected(report)
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="eyebrow mb-2">Reports</p>
          <h1 className="font-display text-2xl font-semibold text-bone">Herd, disease & economic reports</h1>
        </div>
        <div className="flex items-center gap-2">
          <select
            value={kind}
            onChange={(e) => setKind(e.target.value as ReportKind)}
            className="rounded-xl border border-line bg-abyss px-3 py-2.5 text-sm text-bone focus:border-signal/50 focus:outline-none"
          >
            {KINDS.map((k) => (
              <option key={k.id} value={k.id}>
                {k.label}
              </option>
            ))}
          </select>
          <button onClick={generate} disabled={busy} className="btn-primary !px-4 !py-2.5 text-sm disabled:opacity-50">
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
            Generate
          </button>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-[1fr_1.4fr]">
        {/* list */}
        <section className="glass rounded-2xl p-5">
          <h2 className="mb-3 text-sm font-medium text-bone">Generated reports</h2>
          {loading ? (
            <p className="py-8 text-center text-sm text-muted">Loading…</p>
          ) : !data?.reports.length ? (
            <p className="py-8 text-center text-sm text-muted">No reports yet — generate your first above.</p>
          ) : (
            <div className="space-y-2">
              {data.reports.map((r) => (
                <button
                  key={r.id}
                  onClick={() => open(r.id)}
                  className={cx(
                    'flex w-full items-center gap-3 rounded-xl border p-3.5 text-left transition-colors',
                    selected?.id === r.id ? 'border-signal/40 bg-signal/[0.06]' : 'border-line bg-white/[0.02] hover:bg-white/[0.05]',
                  )}
                >
                  <FileBarChart className="h-4 w-4 shrink-0 text-signal" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-bone">{r.title}</p>
                    <p className="font-mono text-[10px] text-muted">
                      {new Date(r.createdAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}
                    </p>
                  </div>
                  <span className="rounded-full border border-line px-2 py-0.5 font-mono text-[9px] uppercase text-muted">
                    {r.kind}
                  </span>
                </button>
              ))}
            </div>
          )}
        </section>

        {/* detail */}
        <section className="glass rounded-2xl p-5">
          {!selected ? (
            <div className="grid h-full min-h-[300px] place-items-center text-center">
              <p className="max-w-xs text-sm text-muted">Select a report to view its metrics, or generate a new one.</p>
            </div>
          ) : (
            <ReportDetail report={selected} />
          )}
        </section>
      </div>
    </div>
  )
}

function ReportDetail({ report }: { report: ReportFull }) {
  const s = report.payload.summary
  function download(fmt: 'json' | 'csv') {
    let content: string
    let mime: string
    if (fmt === 'json') {
      content = JSON.stringify(report, null, 2)
      mime = 'application/json'
    } else {
      const flat: Record<string, unknown> = { ...s, ...(report.payload.disease ?? {}), ...(report.payload.economic ?? {}) }
      content = 'metric,value\n' + Object.entries(flat).map(([k, v]) => `${k},${v}`).join('\n')
      mime = 'text/csv'
    }
    const url = URL.createObjectURL(new Blob([content], { type: mime }))
    const a = document.createElement('a')
    a.href = url
    a.download = `${report.title.replace(/\s+/g, '-').toLowerCase()}.${fmt}`
    a.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div>
      <div className="mb-4 flex items-start justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-semibold text-bone">{report.title}</h2>
          <p className="font-mono text-[11px] text-muted">
            {new Date(report.periodStart).toLocaleDateString('en-IN')} → {new Date(report.periodEnd).toLocaleDateString('en-IN')}
          </p>
        </div>
        <div className="flex gap-1.5">
          <button onClick={() => download('csv')} className="btn-ghost !px-3 !py-1.5 text-xs">
            <Download className="h-3.5 w-3.5" /> CSV
          </button>
          <button onClick={() => download('json')} className="btn-ghost !px-3 !py-1.5 text-xs">
            <Download className="h-3.5 w-3.5" /> JSON
          </button>
        </div>
      </div>

      <div className="mb-4 flex items-center gap-2">
        <TrendingUp className="h-4 w-4 text-signal" />
        <h3 className="text-sm font-medium text-bone">Herd summary</h3>
      </div>
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
        <Metric label="Herd size" value={String(s.herdSize)} />
        <Metric label="Avg FMD risk" value={`${s.avgRisk}/100`} tone={s.avgRisk >= BAND_THRESHOLDS.high ? 'alert' : s.avgRisk >= BAND_THRESHOLDS.moderate ? 'amber' : 'vital'} />
        <Metric label="Avg temp" value={s.avgTemp != null ? `${s.avgTemp}°C` : '—'} />
        <Metric label="Critical" value={String(s.criticalRisk)} tone="alert" />
        <Metric label="High risk" value={String(s.highRisk)} tone="alert" />
        <Metric label="Moderate" value={String(s.moderateRisk)} tone="amber" />
        <Metric label="Alerts in period" value={String(s.alertsInPeriod)} />
      </div>

      {report.payload.disease && (
        <>
          <div className="mb-3 mt-5 flex items-center gap-2">
            <ShieldAlert className="h-4 w-4 text-alert" />
            <h3 className="text-sm font-medium text-bone">Disease surveillance</h3>
          </div>
          <div className="grid grid-cols-3 gap-2.5">
            <Metric label="FMD suspected" value={String(report.payload.disease.fmdSuspected)} tone="alert" />
            <Metric label="Isolation advised" value={String(report.payload.disease.isolationRecommended)} tone="amber" />
            <Metric label="Vaccination due" value={String(report.payload.disease.vaccinationDue)} />
          </div>
        </>
      )}

      {report.payload.economic && (
        <>
          <div className="mb-3 mt-5 flex items-center gap-2">
            <IndianRupee className="h-4 w-4 text-vital" />
            <h3 className="text-sm font-medium text-bone">Economic impact</h3>
          </div>
          <div className="grid grid-cols-3 gap-2.5">
            <Metric label="Herd value" value={inr(report.payload.economic.herdValue)} />
            <Metric label="Loss avoided" value={inr(report.payload.economic.estimatedLossAvoided)} tone="vital" />
            <Metric label="Subscription ROI" value={`${report.payload.economic.subscriptionRoiMultiple}×`} tone="vital" />
          </div>
        </>
      )}
    </div>
  )
}

function Metric({ label, value, tone }: { label: string; value: string; tone?: 'alert' | 'amber' | 'vital' }) {
  const toneCls = tone === 'alert' ? 'text-alert' : tone === 'amber' ? 'text-amber' : tone === 'vital' ? 'text-vital' : 'text-bone'
  return (
    <div className="rounded-xl border border-line bg-white/[0.02] p-3">
      <p className="font-mono text-[9px] uppercase tracking-wide text-muted">{label}</p>
      <p className={cx('mt-1 font-display text-lg font-semibold tabular-nums', toneCls)}>{value}</p>
    </div>
  )
}
