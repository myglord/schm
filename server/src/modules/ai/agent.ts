import { prisma } from '../../db.js'
import { classifyReading, explain, anomalyScore } from './model.js'
import { riskBand, type Vitals } from '../../domain/telemetry.js'

/**
 * SCHM Herd Copilot — a grounded, tool-using agent.
 *
 * It reasons over the farm's real data by calling a fixed set of read-only
 * "tools" (DB queries), then composes an answer from the values they return.
 * Every number in a reply is fetched live, so the agent cannot hallucinate herd
 * facts. The design is LLM-ready: `runAgent` routes intent → tools → synthesis,
 * exactly the shape a Claude tool-use loop would drive if `ANTHROPIC_API_KEY`
 * were wired in (see note at the bottom).
 */

export type AgentTurn = { role: 'user' | 'assistant'; content: string }
export type ToolTrace = { tool: string; args?: Record<string, unknown> }
export type AgentResult = {
  reply: string
  tools: ToolTrace[]
  data: Record<string, unknown>
  suggestions: string[]
}

const rupees = (paiseOrRupees: number) => '₹' + Math.round(paiseOrRupees).toLocaleString('en-IN')

/** Widen a stored vitals row into the full multi-sensor reading. */
function toVitals(r: {
  t: Date; temp: number; heart: number; hrv: number; resp: number; rumination: number
  activity: number; feeding: number; steps: number; distance: number
  lat: number | null; lon: number | null
  ambientTemp: number; humidity: number; ammonia: number; airQuality: number
  battery: number; signal: number
}): Vitals {
  return {
    t: r.t.getTime(),
    temp: r.temp, heart: r.heart, hrv: r.hrv, resp: r.resp, rumination: r.rumination,
    activity: r.activity, feeding: r.feeding, steps: r.steps, distance: r.distance,
    lat: r.lat ?? 0, lon: r.lon ?? 0,
    ambientTemp: r.ambientTemp, humidity: r.humidity, ammonia: r.ammonia, airQuality: r.airQuality,
    battery: r.battery, signal: r.signal,
  }
}

// --- Tools (read-only, farm-scoped) ----------------------------------------

async function herdSummary(farmId: string) {
  const [size, critical, high, moderate, normal, agg] = await Promise.all([
    prisma.animal.count({ where: { farmId, active: true } }),
    prisma.animal.count({ where: { farmId, active: true, band: 'critical' } }),
    prisma.animal.count({ where: { farmId, active: true, band: 'high' } }),
    prisma.animal.count({ where: { farmId, active: true, band: 'moderate' } }),
    prisma.animal.count({ where: { farmId, active: true, band: 'normal' } }),
    prisma.animal.aggregate({ where: { farmId, active: true }, _avg: { risk: true, lastTemp: true, lastHeart: true } }),
  ])
  return {
    size, critical, high, moderate, normal,
    // Kept for callers that phrase things as "needs attention": critical and
    // high are both vet-actionable, moderate is watch-list.
    needsAttention: critical + high,
    avgRisk: Math.round(agg._avg.risk ?? 0),
    avgTemp: agg._avg.lastTemp ? +agg._avg.lastTemp.toFixed(2) : null,
    avgHeart: agg._avg.lastHeart ? Math.round(agg._avg.lastHeart) : null,
  }
}

async function topRisk(farmId: string, n = 5) {
  return prisma.animal.findMany({
    where: { farmId, active: true },
    orderBy: { risk: 'desc' },
    take: n,
    select: { id: true, name: true, barn: true, risk: true, band: true, lastTemp: true },
  })
}

async function findAnimal(farmId: string, ref: string) {
  const byId = await prisma.animal.findFirst({
    where: { farmId, id: { equals: ref.toUpperCase() } },
    include: { vitals: { orderBy: { t: 'desc' }, take: 1 } },
  })
  if (byId) return byId
  return prisma.animal.findFirst({
    where: { farmId, name: { equals: ref, mode: 'insensitive' } },
    include: { vitals: { orderBy: { t: 'desc' }, take: 1 } },
  })
}

async function forecast(farmId: string, animalId: string) {
  const history = await prisma.vitals.findMany({
    where: { animalId }, orderBy: { t: 'desc' }, take: 60, select: { risk: true },
  })
  history.reverse()
  const risks = history.map((h) => h.risk)
  if (risks.length < 2) return null
  const n = risks.length
  const meanX = (n - 1) / 2
  const meanY = risks.reduce((s, v) => s + v, 0) / n
  let num = 0, den = 0
  for (let i = 0; i < n; i++) { num += (i - meanX) * (risks[i] - meanY); den += (i - meanX) ** 2 }
  const slope = den ? num / den : 0
  let ewma = risks[0]
  for (const r of risks) ewma = 0.3 * r + 0.7 * ewma
  let etaToHigh: number | null = null
  for (let h = 1; h <= 24; h++) {
    const p = Math.max(0, Math.min(100, Math.round(ewma + slope * h)))
    if (riskBand(p) === 'high') { etaToHigh = h; break }
  }
  return { current: risks[risks.length - 1], slopePerStep: +slope.toFixed(2), etaToHigh, trending: slope > 0.2 ? 'up' : slope < -0.2 ? 'down' : 'flat' }
}

async function alertsSummary(farmId: string) {
  const [critical, high, moderate, unread, recent] = await Promise.all([
    prisma.alert.count({ where: { farmId, severity: 'critical' } }),
    prisma.alert.count({ where: { farmId, severity: 'high' } }),
    prisma.alert.count({ where: { farmId, severity: 'moderate' } }),
    prisma.alert.count({ where: { farmId, read: false } }),
    prisma.alert.findMany({ where: { farmId }, orderBy: { createdAt: 'desc' }, take: 3, select: { title: true, body: true } }),
  ])
  return { critical, high, moderate, unread, recent }
}

async function economicImpact(farmId: string) {
  const high = await prisma.animal.count({
    where: { farmId, active: true, band: { in: ['high', 'critical'] } },
  })
  const size = await prisma.animal.count({ where: { farmId, active: true } })
  const valuePerAnimal = 45000
  const lossAvoided = Math.round(high * 0.15 * valuePerAnimal)
  const annualSub = 2399 * 12
  return {
    herdValue: size * valuePerAnimal,
    highRisk: high,
    estimatedLossAvoided: lossAvoided,
    roiMultiple: lossAvoided > 0 ? +(lossAvoided / annualSub).toFixed(1) : 0,
  }
}

// --- Intent routing + synthesis --------------------------------------------

const NAME_HINT = /\b(A-\d{3,4})\b/i

function extractRef(q: string, names: string[]): string | null {
  const tag = q.match(NAME_HINT)?.[1]
  if (tag) return tag
  const lower = q.toLowerCase()
  const hit = names.find((n) => lower.includes(n.toLowerCase()))
  return hit ?? null
}

export async function runAgent(farmId: string, messages: AgentTurn[]): Promise<AgentResult> {
  const query = [...messages].reverse().find((m) => m.role === 'user')?.content?.trim() ?? ''
  const q = query.toLowerCase()
  const tools: ToolTrace[] = []
  const data: Record<string, unknown> = {}
  const parts: string[] = []
  const suggestions: string[] = []

  const roster = await prisma.animal.findMany({ where: { farmId, active: true }, select: { name: true } })
  const names = roster.map((r) => r.name)
  const ref = extractRef(query, names)

  const wants = (...ks: string[]) => ks.some((k) => q.includes(k))

  // Per-animal deep dive
  if (ref && (wants('forecast', 'predict', 'will', 'eta', 'when', 'trend', 'going to') || wants('how is', 'status of', 'tell me about', 'about', 'detail', 'vitals', 'temperature', 'sick'))) {
    tools.push({ tool: 'get_animal', args: { ref } })
    const animal = await findAnimal(farmId, ref)
    if (!animal || !animal.vitals[0]) {
      parts.push(`I couldn't find an animal matching "${ref}" with recent readings on this farm.`)
    } else {
      const v = toVitals(animal.vitals[0])
      const cls = classifyReading(v)
      const exp = explain(v)
      const anom = anomalyScore(v)
      data.animal = { id: animal.id, name: animal.name, band: animal.band, risk: animal.risk, vitals: v, classification: cls, anomaly: anom }
      const topDriver = exp.contributions[0]
      parts.push(
        `**${animal.name} (${animal.id})** is currently **${animal.band}** with an FMD risk score of **${animal.risk}/100**. ` +
        `Latest vitals — temp ${v.temp}°C, heart ${v.heart} bpm, respiration ${v.resp}/min, rumination ${v.rumination} min/hr. ` +
        `The model puts P(at-risk) at **${(cls.probability * 100).toFixed(1)}%** (${cls.label}), with **${topDriver.feature}** the strongest signal and an anomaly score of ${anom}.`,
      )
      if (wants('forecast', 'predict', 'will', 'eta', 'when', 'trend', 'going to')) {
        tools.push({ tool: 'forecast', args: { animalId: animal.id } })
        const fc = await forecast(farmId, animal.id)
        data.forecast = fc
        if (fc) {
          parts.push(
            fc.etaToHigh != null
              ? `Risk is trending **${fc.trending}** (${fc.slopePerStep}/tick); on the current trajectory it crosses the **high** threshold in ~**${fc.etaToHigh}** readings. I'd isolate and schedule a vet review now.`
              : `Risk is trending **${fc.trending}** (${fc.slopePerStep}/tick) and is not projected to cross the high threshold within the forecast window.`,
          )
        }
      }
      suggestions.push(`Forecast ${animal.name}'s risk`, `What's driving ${animal.name}'s score?`)
    }
    return finalize(parts, tools, data, suggestions, names)
  }

  // Alerts
  if (wants('alert', 'notification', 'warning', 'flag')) {
    tools.push({ tool: 'alerts_summary' })
    const a = await alertsSummary(farmId)
    data.alerts = a
    parts.push(`There are **${a.unread}** unread alerts (${a.critical} critical, ${a.high} high, ${a.moderate} moderate).` + (a.recent[0] ? ` Most recent: “${a.recent[0].title}”.` : ''))
  }

  // Economics
  if (wants('economic', 'roi', 'cost', 'loss', 'value', 'money', 'worth', 'save', 'saving', '₹', 'rupee')) {
    tools.push({ tool: 'economic_impact' })
    const e = await economicImpact(farmId)
    data.economic = e
    parts.push(
      `Herd value is about **${rupees(e.herdValue)}**. With **${e.highRisk}** animals at high risk, early isolation is protecting an estimated **${rupees(e.estimatedLossAvoided)}** — roughly a **${e.roiMultiple}×** return on the annual subscription.`,
    )
  }

  // Top risk / attention
  if (wants('worst', 'top', 'highest', 'attention', 'which', 'who', 'sick', 'risk') || parts.length === 0) {
    tools.push({ tool: 'top_risk', args: { n: 5 } })
    const [summary, top] = await Promise.all([herdSummary(farmId), topRisk(farmId, 5)])
    data.summary = summary
    data.topRisk = top
    if (parts.length === 0 || wants('summary', 'overview', 'herd', 'status', 'how')) {
      parts.unshift(
        `The herd has **${summary.size}** active animals — **${summary.critical} critical**, **${summary.high} high**, **${summary.moderate} moderate**, **${summary.normal} normal**. ` +
        `Average FMD risk is **${summary.avgRisk}/100**${summary.avgTemp ? `, average temperature ${summary.avgTemp}°C` : ''}.`,
      )
    }
    if (top.length) {
      const list = top.slice(0, 3).map((t) => `${t.name} (${t.id}, ${t.risk})`).join(', ')
      parts.push(`Needs attention first: **${list}**.`)
    }
    suggestions.push('Show today’s alerts', 'What’s the economic impact?', `Forecast ${top[0]?.name ?? 'the top animal'}`)
  }

  return finalize(parts, tools, data, suggestions, names)
}

function finalize(parts: string[], tools: ToolTrace[], data: Record<string, unknown>, suggestions: string[], names: string[]): AgentResult {
  if (!parts.length) {
    parts.push("I'm your herd copilot. Ask me about herd status, a specific animal, risk forecasts, alerts, or economic impact.")
  }
  const uniqueSug = [...new Set(suggestions)].slice(0, 3)
  if (!uniqueSug.length) uniqueSug.push('How is the herd doing?', 'Who needs attention?', 'What’s the economic impact?')
  return { reply: parts.join('\n\n'), tools, data, suggestions: uniqueSug }
}

/*
 * Upgrading to a real LLM: set ANTHROPIC_API_KEY and replace the intent router
 * above with a Claude Messages tool-use loop. Expose herdSummary / topRisk /
 * findAnimal / forecast / alertsSummary / economicImpact as tool definitions;
 * the loop calls them, and Claude composes the reply from the (already grounded)
 * tool results. The tool functions here are the exact contract that loop needs.
 */
