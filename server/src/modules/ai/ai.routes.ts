import { Router } from 'express'
import { z } from 'zod'
import { prisma } from '../../db.js'
import { asyncHandler } from '../../http/async.js'
import { validate } from '../../http/middleware/validate.js'
import { requireAuth, requireSurface, scopedFarmId } from '../../http/middleware/auth.js'
import { notFound } from '../../http/errors.js'
import { classifyReading, explain, anomalyScore, modelInfo } from './model.js'
import { riskScore, riskBand, type Vitals } from '../../domain/telemetry.js'
import { runAgent, type AgentTurn } from './agent.js'

export const aiRouter = Router()
aiRouter.use(requireAuth, requireSurface('ai'))

// POST /ai/agent — the herd copilot. Grounded, tool-using agent over farm data.
const agentSchema = z.object({
  messages: z
    .array(z.object({ role: z.enum(['user', 'assistant']), content: z.string().min(1).max(2000) }))
    .min(1)
    .max(20),
})
aiRouter.post(
  '/agent',
  validate({ body: agentSchema }),
  asyncHandler(async (req, res) => {
    const farmId = scopedFarmId(req)
    const { messages } = req.body as { messages: AgentTurn[] }
    const result = await runAgent(farmId, messages)
    res.json(result)
  }),
)

// GET /ai/model — model metadata + evaluation metrics.
aiRouter.get(
  '/model',
  asyncHandler(async (_req, res) => {
    res.json({ model: modelInfo() })
  }),
)

// POST /ai/predict — classify an arbitrary reading.
const readingSchema = z.object({
  temp: z.number(),
  heart: z.number(),
  resp: z.number(),
  rumination: z.number(),
  activity: z.number().default(55),
  humidity: z.number().default(64),
  ammonia: z.number().default(11),
  battery: z.number().default(90),
  signal: z.number().default(95),
})
aiRouter.post(
  '/predict',
  validate({ body: readingSchema }),
  asyncHandler(async (req, res) => {
    const v: Vitals = { t: Date.now(), ...(req.body as z.infer<typeof readingSchema>) }
    res.json({
      classification: classifyReading(v),
      anomaly: anomalyScore(v),
      heuristicRisk: riskScore(v),
      band: riskBand(riskScore(v)),
      explanation: explain(v),
    })
  }),
)

// GET /ai/animals/:id — full AI assessment of an animal's latest reading.
aiRouter.get(
  '/animals/:id',
  validate({ params: z.object({ id: z.string() }) }),
  asyncHandler(async (req, res) => {
    const farmId = scopedFarmId(req)
    const animal = await prisma.animal.findFirst({
      where: { id: req.params.id, farmId },
      include: { vitals: { orderBy: { t: 'desc' }, take: 1 } },
    })
    if (!animal || !animal.vitals[0]) throw notFound('Animal or vitals not found')
    const r = animal.vitals[0]
    const v: Vitals = {
      t: r.t.getTime(),
      temp: r.temp, heart: r.heart, resp: r.resp, rumination: r.rumination,
      activity: r.activity, humidity: r.humidity, ammonia: r.ammonia,
      battery: r.battery, signal: r.signal,
    }
    res.json({
      animalId: animal.id,
      name: animal.name,
      classification: classifyReading(v),
      anomaly: anomalyScore(v),
      explanation: explain(v),
    })
  }),
)

// GET /ai/animals/:id/forecast — project risk forward via EWMA + linear trend.
aiRouter.get(
  '/animals/:id/forecast',
  validate({
    params: z.object({ id: z.string() }),
    query: z.object({ horizon: z.coerce.number().int().min(1).max(48).default(12) }),
  }),
  asyncHandler(async (req, res) => {
    const farmId = scopedFarmId(req)
    const animal = await prisma.animal.findFirst({
      where: { id: req.params.id, farmId },
      select: { id: true, name: true },
    })
    if (!animal) throw notFound('Animal not found')
    const history = await prisma.vitals.findMany({
      where: { animalId: animal.id },
      orderBy: { t: 'desc' },
      take: 60,
      select: { risk: true, t: true },
    })
    history.reverse()
    const risks = history.map((h) => h.risk)
    if (risks.length < 2) {
      res.json({ animalId: animal.id, forecast: [], note: 'Not enough history yet' })
      return
    }
    // Linear least-squares slope over recent samples + EWMA level.
    const n = risks.length
    const xs = risks.map((_, i) => i)
    const meanX = (n - 1) / 2
    const meanY = risks.reduce((s, v) => s + v, 0) / n
    let num = 0, den = 0
    for (let i = 0; i < n; i++) {
      num += (xs[i] - meanX) * (risks[i] - meanY)
      den += (xs[i] - meanX) ** 2
    }
    const slope = den ? num / den : 0
    let ewma = risks[0]
    const alpha = 0.3
    for (const r of risks) ewma = alpha * r + (1 - alpha) * ewma

    const horizon = Number(req.query.horizon)
    const forecast: Array<{ step: number; risk: number; band: string }> = []
    for (let h = 1; h <= horizon; h++) {
      const projected = Math.max(0, Math.min(100, Math.round(ewma + slope * h)))
      forecast.push({ step: h, risk: projected, band: riskBand(projected) })
    }
    const crossesHigh = forecast.find((f) => f.band === 'high')
    res.json({
      animalId: animal.id,
      name: animal.name,
      current: risks[risks.length - 1],
      slopePerStep: +slope.toFixed(3),
      forecast,
      etaToHigh: crossesHigh ? crossesHigh.step : null,
    })
  }),
)
