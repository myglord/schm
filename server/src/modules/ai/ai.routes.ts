import { Router } from 'express'
import { z } from 'zod'
import { readFileSync, existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

import { prisma } from '../../db.js'
import { asyncHandler } from '../../http/async.js'
import { validate } from '../../http/middleware/validate.js'
import { requireAuth, requireSurface, scopedFarmId } from '../../http/middleware/auth.js'
import { notFound } from '../../http/errors.js'
import { classifyReading, explain, anomalyScore, modelInfo } from './model.js'
import {
  BAND_THRESHOLDS,
  BASELINE,
  clinicalIndex,
  riskBand,
  riskScore,
  thi,
  type Vitals,
} from '../../domain/telemetry.js'
import { Preprocessor } from '../../domain/preprocess.js'
import { extractFeatures, FEATURE_NAMES, FEATURE_UNITS, healthyReference } from '../../domain/features.js'
import {
  FEATURE_WINDOW,
  SEQ_LEN,
  SUSTAIN_ALPHA,
  WARMUP_EPOCHS,
  pipelines,
  schmfInfo,
  scoreSequence,
} from './schmf.js'
import { BAND_CHANNELS, channelStatus } from '../alerts/notify.js'
import { runAgent, type AgentTurn } from './agent.js'

const __dirname = dirname(fileURLToPath(import.meta.url))
const EVALUATION_PATH = join(__dirname, '..', '..', '..', 'prisma', 'data', 'evaluation.results.json')

export const aiRouter = Router()
aiRouter.use(requireAuth, requireSurface('ai'))

// ---------------------------------------------------------------------------
// Herd copilot
// ---------------------------------------------------------------------------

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
    res.json(await runAgent(farmId, messages))
  }),
)

// ---------------------------------------------------------------------------
// Model cards
// ---------------------------------------------------------------------------

/**
 * GET /ai/architecture — the whole framework in one payload, so the console can
 * render the five layers without hard-coding any of the constants that define
 * them. Everything here is read from the live modules, not duplicated.
 */
aiRouter.get(
  '/architecture',
  asyncHandler(async (_req, res) => {
    res.json({
      layers: [
        {
          id: 1,
          name: 'Data Acquisition',
          paper: '§III-A',
          detail: 'Physiological, behavioural and environmental sensing.',
          channels: {
            physiological: ['temp', 'heart', 'hrv', 'resp', 'rumination'],
            behavioural: ['activity', 'feeding', 'steps', 'distance', 'lat/lon'],
            environmental: ['ambientTemp', 'humidity', 'ammonia', 'airQuality'],
          },
          baselines: BASELINE,
        },
        {
          id: 2,
          name: 'Communication',
          paper: '§III-B',
          detail: 'BLE wearable → collar node → LoRaWAN → farm gateway → cellular/satellite backhaul.',
        },
        {
          id: 3,
          name: 'Data Preprocessing & Feature Engineering',
          paper: '§III-C',
          detail: 'Kalman imputation → THI compensation → IQR outlier gate → EWMA smoothing.',
          features: FEATURE_NAMES.map((name) => ({ name, unit: FEATURE_UNITS[name] })),
          featureWindow: FEATURE_WINDOW,
        },
        {
          id: 4,
          name: 'Intelligence',
          paper: '§III-C',
          detail: 'LSTM autoencoder + Isolation Forest, fused as S = α·S_lstm + β·S_iforest.',
          model: schmfInfo(),
          sequenceLength: SEQ_LEN,
          warmupEpochs: WARMUP_EPOCHS,
        },
        {
          id: 5,
          name: 'Decision Support & Early Warning',
          paper: '§III-D',
          detail: 'Four-band risk ladder, escalation-triggered alerts, multi-channel dispatch.',
          bands: BAND_THRESHOLDS,
          channelsByBand: BAND_CHANNELS,
          // Named distinctly from Layer 1's sensor `channels`: same word, two
          // completely different shapes, and a consumer that keys off the
          // presence of `channels` would happily render one as the other.
          notificationChannels: channelStatus(),
          temporalIntegration: { ewmaAlpha: SUSTAIN_ALPHA, effectiveMemoryEpochs: Math.round(1 / SUSTAIN_ALPHA) },
        },
      ],
    })
  }),
)

/** GET /ai/schmf — the Intelligence Layer's model card. */
aiRouter.get(
  '/schmf',
  asyncHandler(async (_req, res) => {
    res.json({ model: schmfInfo(), livePipelines: pipelines.size })
  }),
)

/** GET /ai/model — the supervised per-reading classifier that runs alongside. */
aiRouter.get(
  '/model',
  asyncHandler(async (_req, res) => {
    res.json({ model: modelInfo() })
  }),
)

/**
 * GET /ai/evaluation — the §IV results, as produced by `npm run evaluate`.
 * Returns 404 rather than inventing numbers when the harness has not been run.
 */
aiRouter.get(
  '/evaluation',
  asyncHandler(async (_req, res) => {
    if (!existsSync(EVALUATION_PATH)) {
      throw notFound('No evaluation results yet — run `npm run evaluate` in the server package.')
    }
    res.json(JSON.parse(readFileSync(EVALUATION_PATH, 'utf8')))
  }),
)

// ---------------------------------------------------------------------------
// Ad-hoc prediction
// ---------------------------------------------------------------------------

/**
 * POST /ai/predict — score a single hypothetical reading.
 *
 * This is the "what if" endpoint behind the AI Lab sliders, so it takes a raw
 * reading and does its own environmental correction. It deliberately cannot
 * return an Intelligence Layer score: the LSTM needs a sequence, and one
 * reading is not one. Saying so is more useful than returning a number that
 * looks like the real thing.
 */
const readingSchema = z.object({
  temp: z.number().min(30).max(45),
  heart: z.number().min(20).max(200),
  hrv: z.number().min(1).max(250).default(BASELINE.hrv),
  resp: z.number().min(5).max(120),
  rumination: z.number().min(0).max(60),
  activity: z.number().min(0).max(100).default(BASELINE.activity),
  feeding: z.number().min(0).max(60).default(BASELINE.feeding),
  steps: z.number().min(0).max(2000).default(BASELINE.steps),
  distance: z.number().min(0).max(20000).default(BASELINE.distance),
  lat: z.number().default(0),
  lon: z.number().default(0),
  ambientTemp: z.number().min(-20).max(60).default(27),
  humidity: z.number().min(0).max(100).default(64),
  ammonia: z.number().min(0).max(100).default(11),
  airQuality: z.number().min(0).max(500).default(48),
  battery: z.number().min(0).max(100).default(90),
  signal: z.number().min(0).max(100).default(95),
})

aiRouter.post(
  '/predict',
  validate({ body: readingSchema }),
  asyncHandler(async (req, res) => {
    const v: Vitals = { t: Date.now(), ...(req.body as z.infer<typeof readingSchema>) }
    const risk = riskScore(v)
    const thiValue = thi(v.ambientTemp, v.humidity)
    res.json({
      classification: classifyReading(v),
      anomaly: anomalyScore(v),
      clinicalRisk: risk,
      band: riskBand(risk),
      environment: {
        thi: +thiValue.toFixed(2),
        heatStress: +Math.max(0, thiValue - 72).toFixed(2),
        note:
          thiValue > 72
            ? 'Above the heat-stress threshold — the clinical index has subtracted the environmental load before scoring.'
            : 'Thermally neutral; no environmental correction applied.',
      },
      explanation: explain(v),
      intelligenceLayer: {
        available: false,
        reason: `The LSTM autoencoder scores a ${SEQ_LEN}-step sequence of feature vectors, each built from ${FEATURE_WINDOW} readings. A single reading cannot produce one — see GET /ai/animals/:id/pipeline for a live animal's real score.`,
      },
    })
  }),
)

// ---------------------------------------------------------------------------
// Per-animal assessment
// ---------------------------------------------------------------------------

const VITALS_SELECT = {
  t: true, temp: true, heart: true, hrv: true, resp: true, rumination: true,
  activity: true, feeding: true, steps: true, distance: true, lat: true, lon: true,
  ambientTemp: true, humidity: true, ammonia: true, airQuality: true,
  thi: true, imputed: true, rejected: true,
  sLstm: true, sIforest: true, sFused: true, clinical: true, risk: true,
  battery: true, signal: true,
} as const

/** GET /ai/animals/:id — assessment of the animal's latest reading. */
aiRouter.get(
  '/animals/:id',
  validate({ params: z.object({ id: z.string() }) }),
  asyncHandler(async (req, res) => {
    const farmId = scopedFarmId(req)
    const animal = await prisma.animal.findFirst({
      where: { id: req.params.id, farmId },
      include: { vitals: { orderBy: { t: 'desc' }, take: 1, select: VITALS_SELECT } },
    })
    if (!animal || !animal.vitals[0]) throw notFound('Animal or vitals not found')
    const r = animal.vitals[0]

    res.json({
      animalId: animal.id,
      name: animal.name,
      band: animal.band,
      risk: animal.risk,
      clinicalRisk: r.clinical,
      intelligence: r.sFused === null
        ? { available: false, reason: 'Intelligence Layer still warming up for this animal.' }
        : { available: true, sLstm: r.sLstm, sIforest: r.sIforest, sFused: r.sFused },
      preprocessing: {
        thi: r.thi,
        heatStress: +Math.max(0, r.thi - 72).toFixed(2),
        imputed: r.imputed ? r.imputed.split(',') : [],
        rejected: r.rejected ? r.rejected.split(',') : [],
      },
      classification: classifyReading(r),
      anomaly: anomalyScore(r),
      explanation: explain(r),
    })
  }),
)

/**
 * GET /ai/animals/:id/pipeline — replay all five layers over the animal's
 * recent history and return the full trace.
 *
 * This is the auditability endpoint: it shows the raw readings, what each
 * preprocessing step changed, the eight engineered features against their
 * healthy reference, and the two detector scores that produced the band. If a
 * vet disputes an alert, this is the page that answers them.
 *
 * It recomputes from stored readings rather than reading the live in-memory
 * pipeline, so it is reproducible and survives a restart.
 */
aiRouter.get(
  '/animals/:id/pipeline',
  validate({ params: z.object({ id: z.string() }) }),
  asyncHandler(async (req, res) => {
    const farmId = scopedFarmId(req)
    const animal = await prisma.animal.findFirst({
      where: { id: req.params.id, farmId },
      select: { id: true, name: true, band: true, risk: true },
    })
    if (!animal) throw notFound('Animal not found')

    const need = WARMUP_EPOCHS + 8
    const rows = await prisma.vitals.findMany({
      where: { animalId: animal.id },
      orderBy: { t: 'desc' },
      take: need,
      select: VITALS_SELECT,
    })
    rows.reverse()

    if (!rows.length) throw notFound('No readings for this animal yet')

    // Replay the preprocessing + feature pipeline over the stored history.
    const pre = new Preprocessor()
    const window: ReturnType<Preprocessor['process']>[] = []
    const seq: number[][] = []
    const trace: Array<{ t: number; thi: number; imputed: string[]; rejected: string[]; clinical: number }> = []

    for (const r of rows) {
      const processed = pre.process({
        t: r.t.getTime(),
        temp: r.temp, heart: r.heart, hrv: r.hrv, resp: r.resp, rumination: r.rumination,
        activity: r.activity, feeding: r.feeding, steps: r.steps, distance: r.distance,
        ambientTemp: r.ambientTemp, humidity: r.humidity, ammonia: r.ammonia, airQuality: r.airQuality,
      })
      window.push(processed)
      if (window.length > FEATURE_WINDOW) window.shift()
      if (window.length === FEATURE_WINDOW) {
        seq.push(extractFeatures(window))
        if (seq.length > SEQ_LEN) seq.shift()
      }
      trace.push({
        t: r.t.getTime(),
        thi: processed.thi,
        imputed: processed.imputed,
        rejected: processed.outliers,
        clinical: clinicalIndex(processed.values),
      })
    }

    const score = seq.length === SEQ_LEN ? scoreSequence(seq) : null
    const features = seq.length ? seq[seq.length - 1] : null
    const reference = healthyReference()

    res.json({
      animalId: animal.id,
      name: animal.name,
      band: animal.band,
      risk: animal.risk,
      readingsReplayed: rows.length,
      layer3: {
        featureWindow: FEATURE_WINDOW,
        trace: trace.slice(-24),
        totals: {
          imputedChannels: trace.reduce((s, t) => s + t.imputed.length, 0),
          rejectedChannels: trace.reduce((s, t) => s + t.rejected.length, 0),
          meanThi: +(trace.reduce((s, t) => s + t.thi, 0) / trace.length).toFixed(2),
        },
        features: features
          ? FEATURE_NAMES.map((name, i) => ({
              name,
              unit: FEATURE_UNITS[name],
              value: +features[i].toFixed(3),
              healthy: +reference[i].toFixed(3),
              // Signed relative departure from the healthy reference, so the
              // console can render a diverging bar without recomputing it.
              deviation: reference[i] === 0
                ? +features[i].toFixed(3)
                : +(((features[i] - reference[i]) / Math.abs(reference[i])) * 100).toFixed(1),
            }))
          : null,
      },
      layer4: score
        ? {
            available: true,
            sLstm: score.sLstm,
            sIforest: score.sIforest,
            sFused: score.sFused,
            sSustained: score.sSustained,
            instantRisk: score.instantRisk,
            raw: score.raw,
            featureError: score.featureError,
            modelVersion: score.modelVersion,
          }
        : {
            available: false,
            reason: `Needs ${WARMUP_EPOCHS} readings before the sequence model can score; this animal has ${rows.length}.`,
          },
      layer5: { band: animal.band, risk: animal.risk, thresholds: BAND_THRESHOLDS },
    })
  }),
)

/** GET /ai/animals/:id/forecast — project risk forward via EWMA + linear trend. */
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
    const n = risks.length
    const meanX = (n - 1) / 2
    const meanY = risks.reduce((s, v) => s + v, 0) / n
    let num = 0
    let den = 0
    for (let i = 0; i < n; i++) {
      num += (i - meanX) * (risks[i] - meanY)
      den += (i - meanX) ** 2
    }
    const slope = den ? num / den : 0
    let ewma = risks[0]
    for (const r of risks) ewma = 0.3 * r + 0.7 * ewma

    const horizon = Number(req.query.horizon)
    const forecast: Array<{ step: number; risk: number; band: string }> = []
    for (let h = 1; h <= horizon; h++) {
      const projected = Math.max(0, Math.min(100, Math.round(ewma + slope * h)))
      forecast.push({ step: h, risk: projected, band: riskBand(projected) })
    }
    res.json({
      animalId: animal.id,
      name: animal.name,
      current: risks[risks.length - 1],
      slopePerStep: +slope.toFixed(3),
      forecast,
      etaToHigh: forecast.find((f) => f.band === 'high' || f.band === 'critical')?.step ?? null,
      etaToCritical: forecast.find((f) => f.band === 'critical')?.step ?? null,
    })
  }),
)
