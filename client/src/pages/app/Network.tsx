import { Antenna, RadioTower, Signal, Database, Cpu } from 'lucide-react'
import { useApi } from '@/lib/useApi'
import { cx } from '@/lib/utils'

/**
 * SCHMF Layer 2 — the Communication Layer (§III-B).
 *
 * The point of this page is that "no alert" and "no data" look identical on
 * every other screen in the console. Here they do not: a gateway that stopped
 * reporting means the animals behind it are unobserved, not well, and that is
 * the single most important thing the network view has to make obvious.
 */

type Network = {
  devices: {
    total: number
    online: number
    offline: number
    edgeProcessing: number
    byLink: { ble: number; lorawan: number }
  }
  linkQuality: {
    meanRssiDbm: number
    meanSnrDb: number
    marginalLinks: number
    spreadingFactors: Record<string, number>
  }
  storeAndForward: { bufferedReadings: number; devicesBuffering: number; note: string }
  dutyCycle: {
    totalAirtimeMs: number
    limit: number
    airtimeMsBySpreadingFactor: Record<string, number>
    note: string
  }
  gateways: Array<{
    id: string
    name: string
    kind: string
    backhaul: string
    status: string
    packetsIn: number
    packetsDropped: number
    packetLossRate: number
  }>
}

type GatewayList = {
  gateways: Array<{
    id: string
    name: string
    kind: string
    backhaul: string
    status: string
    devices: number
    rangeM: number
    silentSeconds: number | null
    packetLossRate: number
    queuedReadings: number
  }>
}

export default function Network() {
  const { data: net } = useApi<Network>('/gateways/network')
  const { data: list } = useApi<GatewayList>('/gateways')

  return (
    <div className="space-y-5">
      <div>
        <p className="eyebrow mb-2">Communication layer</p>
        <h1 className="font-display text-2xl font-semibold text-bone">Field network</h1>
        <p className="mt-1 max-w-2xl text-sm text-muted">
          BLE wearable → collar node → LoRaWAN → farm gateway → cellular or satellite backhaul. A silent
          gateway means the animals behind it are unobserved — not healthy.
        </p>
      </div>

      {net && (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Kpi
            icon={Antenna}
            label="Collars reporting"
            value={`${net.devices.online}/${net.devices.total}`}
            tone={net.devices.offline > 0 ? 'alert' : 'vital'}
            sub={net.devices.offline > 0 ? `${net.devices.offline} silent` : 'all online'}
          />
          <Kpi
            icon={Signal}
            label="Mean link"
            value={`${net.linkQuality.meanRssiDbm} dBm`}
            tone={net.linkQuality.marginalLinks > 0 ? 'amber' : 'vital'}
            sub={
              net.linkQuality.marginalLinks > 0
                ? `${net.linkQuality.marginalLinks} marginal (< −110 dBm)`
                : `SNR ${net.linkQuality.meanSnrDb} dB`
            }
          />
          <Kpi
            icon={Database}
            label="Buffered on-device"
            value={String(net.storeAndForward.bufferedReadings)}
            tone={net.storeAndForward.bufferedReadings > 0 ? 'amber' : 'vital'}
            sub={`${net.storeAndForward.devicesBuffering} collars holding data`}
          />
          <Kpi
            icon={Cpu}
            label="Edge processing"
            value={`${net.devices.edgeProcessing}/${net.devices.total}`}
            tone="signal"
            sub="filtering on-collar before transmit"
          />
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-[1.15fr_0.85fr]">
        <section className="glass rounded-2xl border border-line p-5">
          <h3 className="font-display text-base font-semibold text-bone">Gateways</h3>
          <div className="mt-3 space-y-2.5">
            {list?.gateways.map((g) => {
              const down = g.status !== 'online'
              return (
                <div
                  key={g.id}
                  className={cx(
                    'rounded-2xl border p-4',
                    down ? 'border-alert/40 bg-alert/5' : 'border-line bg-white/[0.02]',
                  )}
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="flex items-start gap-3">
                      <span
                        className={cx(
                          'mt-0.5 grid h-9 w-9 place-items-center rounded-xl',
                          down ? 'bg-alert/15 text-alert' : 'bg-vital/10 text-vital',
                        )}
                      >
                        <RadioTower className="h-4.5 w-4.5" strokeWidth={1.6} />
                      </span>
                      <div>
                        <p className="font-display text-sm font-semibold text-bone">{g.name}</p>
                        <p className="font-mono text-[11px] text-muted">
                          {g.id} · {g.kind} · {g.backhaul} backhaul · {(g.rangeM / 1000).toFixed(1)} km
                        </p>
                      </div>
                    </div>
                    <span
                      className={cx(
                        'rounded-full px-2.5 py-1 font-mono text-[10px] uppercase tracking-wider',
                        down ? 'bg-alert/15 text-alert' : 'bg-vital/10 text-vital',
                      )}
                    >
                      {g.status}
                    </span>
                  </div>

                  <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
                    <Mini label="Collars" value={String(g.devices)} />
                    <Mini label="Packet loss" value={`${(g.packetLossRate * 100).toFixed(2)}%`} />
                    <Mini label="Queued" value={String(g.queuedReadings)} />
                    <Mini
                      label="Last heard"
                      value={g.silentSeconds === null ? 'never' : `${g.silentSeconds}s ago`}
                    />
                  </div>

                  {down && (
                    <p className="mt-3 rounded-xl border border-alert/30 bg-alert/5 p-2.5 text-[12px] leading-relaxed text-alert">
                      {g.devices} collar{g.devices === 1 ? '' : 's'} have lost their uplink. They are buffering
                      readings locally and will replay them in order when the link returns — but live risk
                      scoring for those animals is paused until then.
                    </p>
                  )}
                </div>
              )
            })}
            {list && list.gateways.length === 0 && (
              <p className="text-[13px] text-muted">No gateways provisioned for this farm yet.</p>
            )}
          </div>
        </section>

        <div className="space-y-4">
          {net && (
            <>
              <section className="glass rounded-2xl border border-line p-5">
                <h3 className="font-display text-base font-semibold text-bone">Spreading factors</h3>
                <p className="mt-1 text-[12.5px] leading-relaxed text-muted">
                  Higher SF reaches further but occupies the channel far longer. This is the real ceiling on
                  how often a large herd can report.
                </p>
                <div className="mt-3 space-y-1.5">
                  {Object.entries(net.linkQuality.spreadingFactors).map(([sf, count]) => {
                    const airtime = net.dutyCycle.airtimeMsBySpreadingFactor[sf] ?? 0
                    const max = Math.max(...Object.values(net.linkQuality.spreadingFactors))
                    return (
                      <div key={sf} className="flex items-center gap-2">
                        <span className="w-10 shrink-0 font-mono text-[11px] text-muted">SF{sf}</span>
                        <span className="h-2.5 flex-1 overflow-hidden rounded-full bg-white/[0.04]">
                          <span
                            className="block h-full rounded-full bg-signal/60"
                            style={{ width: `${(count / max) * 100}%` }}
                          />
                        </span>
                        <span className="w-8 shrink-0 text-right font-mono text-[11px] tabular-nums text-bone">
                          {count}
                        </span>
                        <span className="w-20 shrink-0 text-right font-mono text-[10px] text-muted">
                          {airtime}ms/tx
                        </span>
                      </div>
                    )
                  })}
                </div>
                <p className="mt-3 text-[11.5px] leading-relaxed text-muted">{net.dutyCycle.note}</p>
              </section>

              <section className="glass rounded-2xl border border-line p-5">
                <h3 className="font-display text-base font-semibold text-bone">Store-and-forward</h3>
                <p className="mt-1 text-[12.5px] leading-relaxed text-muted">
                  {net.storeAndForward.note}
                </p>
                <div className="mt-3 grid grid-cols-2 gap-2">
                  <Mini label="Total airtime" value={`${(net.dutyCycle.totalAirtimeMs / 1000).toFixed(0)}s`} />
                  <Mini label="Duty-cycle limit" value={`${(net.dutyCycle.limit * 100).toFixed(0)}%`} />
                </div>
              </section>
            </>
          )}
        </div>
      </div>
    </div>
  )
}

function Kpi({
  icon: Icon,
  label,
  value,
  sub,
  tone,
}: {
  icon: typeof Antenna
  label: string
  value: string
  sub: string
  tone: 'vital' | 'amber' | 'alert' | 'signal'
}) {
  const toneMap = {
    vital: 'text-vital',
    amber: 'text-amber',
    alert: 'text-alert',
    signal: 'text-signal',
  } as const
  return (
    <div className="glass rounded-2xl border border-line p-4">
      <div className="flex items-center gap-2">
        <Icon className={cx('h-4 w-4', toneMap[tone])} strokeWidth={1.8} />
        <p className="font-mono text-[10px] uppercase tracking-wider text-muted">{label}</p>
      </div>
      <p className={cx('mt-2 font-display text-2xl font-semibold tabular-nums', toneMap[tone])}>{value}</p>
      <p className="mt-0.5 text-[11.5px] text-muted">{sub}</p>
    </div>
  )
}

function Mini({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-line/70 p-2">
      <p className="font-mono text-[9px] uppercase tracking-wider text-muted">{label}</p>
      <p className="mt-0.5 font-mono text-[12px] text-bone">{value}</p>
    </div>
  )
}
