/**
 * SCHMF Layer 2 — Communication (§III-B).
 *
 * The gateway registry and the network health view. A gateway is the
 * aggregation point between the LoRaWAN field network and the cloud; every
 * collar reports through one, and when one goes down the animals behind it are
 * not "fine", they are unobserved. That distinction is the reason this layer
 * has its own endpoints instead of being folded into the device list.
 */
import { Router } from 'express'
import { z } from 'zod'
import { prisma } from '../../db.js'
import { asyncHandler } from '../../http/async.js'
import { validate } from '../../http/middleware/validate.js'
import { requireAuth, requireRole, scopedFarmId } from '../../http/middleware/auth.js'
import { notFound } from '../../http/errors.js'

export const gatewaysRouter = Router()
gatewaysRouter.use(requireAuth)

/**
 * LoRa airtime for a 51-byte uplink at 125 kHz bandwidth, by spreading factor.
 * Higher SF reaches further but occupies the channel far longer — SF12 costs
 * roughly 25× the airtime of SF7 — which is what makes the 1 % duty cycle the
 * binding constraint on how often a large herd can report.
 */
export const AIRTIME_MS_BY_SF: Record<number, number> = {
  7: 118,
  8: 216,
  9: 390,
  10: 698,
  11: 1561,
  12: 2793,
}

/** EU868-style 1 % duty cycle: the share of wall-clock time a node may transmit. */
export const DUTY_CYCLE_LIMIT = 0.01

// GET /gateways — the farm's gateways with live device counts.
gatewaysRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const farmId = scopedFarmId(req)
    const gateways = await prisma.gateway.findMany({
      where: { farmId },
      orderBy: { id: 'asc' },
      include: { _count: { select: { devices: true } } },
    })

    const now = Date.now()
    res.json({
      gateways: gateways.map((g) => {
        // A gateway that has not spoken in two minutes is treated as down
        // regardless of what its stored status says — stale rows lie.
        const silentMs = g.lastSeenAt ? now - g.lastSeenAt.getTime() : Infinity
        const live = g.status === 'provisioned' ? 'provisioned' : silentMs < 120_000 ? 'online' : 'offline'
        const total = g.packetsIn + g.packetsDropped
        return {
          ...g,
          devices: g._count.devices,
          status: live,
          silentSeconds: Number.isFinite(silentMs) ? Math.round(silentMs / 1000) : null,
          packetLossRate: total ? +(g.packetsDropped / total).toFixed(4) : 0,
        }
      }),
    })
  }),
)

/**
 * GET /gateways/network — the whole communication layer in one call: link
 * quality distribution, store-and-forward backlog, and duty-cycle headroom.
 */
gatewaysRouter.get(
  '/network',
  asyncHandler(async (req, res) => {
    const farmId = scopedFarmId(req)
    const [devices, gateways] = await Promise.all([
      prisma.device.findMany({
        where: { farmId },
        select: {
          id: true, status: true, link: true, rssi: true, snr: true,
          spreadingFactor: true, queueDepth: true, airtimeMs: true,
          edgeProcessing: true, gatewayId: true, lastSeenAt: true,
        },
      }),
      prisma.gateway.findMany({ where: { farmId }, select: { id: true, name: true, kind: true, backhaul: true, status: true, packetsIn: true, packetsDropped: true } }),
    ])

    const online = devices.filter((d) => d.status === 'online')
    const backlog = devices.reduce((s, d) => s + d.queueDepth, 0)
    const airtime = devices.reduce((s, d) => s + d.airtimeMs, 0)

    // Link budget: LoRaWAN is workable to about −120 dBm. Anything weaker is a
    // device that will start dropping packets before it goes properly offline.
    const marginal = devices.filter((d) => d.rssi < -110).length
    const bySf = new Map<number, number>()
    for (const d of devices) bySf.set(d.spreadingFactor, (bySf.get(d.spreadingFactor) ?? 0) + 1)

    const meanRssi = devices.length ? devices.reduce((s, d) => s + d.rssi, 0) / devices.length : 0
    const meanSnr = devices.length ? devices.reduce((s, d) => s + d.snr, 0) / devices.length : 0

    res.json({
      devices: {
        total: devices.length,
        online: online.length,
        offline: devices.length - online.length,
        edgeProcessing: devices.filter((d) => d.edgeProcessing).length,
        byLink: {
          ble: devices.filter((d) => d.link === 'ble').length,
          lorawan: devices.filter((d) => d.link === 'lorawan').length,
        },
      },
      linkQuality: {
        meanRssiDbm: +meanRssi.toFixed(1),
        meanSnrDb: +meanSnr.toFixed(1),
        marginalLinks: marginal,
        spreadingFactors: Object.fromEntries([...bySf.entries()].sort((a, b) => a[0] - b[0])),
      },
      storeAndForward: {
        bufferedReadings: backlog,
        devicesBuffering: devices.filter((d) => d.queueDepth > 0).length,
        note:
          'Readings a collar could not transmit are held on the device and replayed as a batch when the uplink returns, so an outage delays the data rather than losing it.',
      },
      dutyCycle: {
        totalAirtimeMs: airtime,
        limit: DUTY_CYCLE_LIMIT,
        airtimeMsBySpreadingFactor: AIRTIME_MS_BY_SF,
        note:
          'A 1 % duty cycle at SF9 (390 ms per uplink) caps a node at roughly one transmission every 39 s. That ceiling, not battery, is what bounds reporting frequency for a large herd.',
      },
      gateways: gateways.map((g) => ({
        ...g,
        packetLossRate: g.packetsIn + g.packetsDropped ? +(g.packetsDropped / (g.packetsIn + g.packetsDropped)).toFixed(4) : 0,
      })),
    })
  }),
)

// POST /gateways — provision a gateway.
const createSchema = z.object({
  id: z.string().min(3).max(40),
  name: z.string().min(1).max(80),
  kind: z.enum(['lorawan', 'cellular', 'satellite']).default('lorawan'),
  backhaul: z.enum(['lorawan', 'cellular', 'satellite']).default('cellular'),
  lat: z.number().optional(),
  lon: z.number().optional(),
  rangeM: z.number().int().min(100).max(20000).default(4000),
})
gatewaysRouter.post(
  '/',
  requireRole('super_admin', 'farm_owner'),
  validate({ body: createSchema }),
  asyncHandler(async (req, res) => {
    const farmId = scopedFarmId(req)
    const body = req.body as z.infer<typeof createSchema>
    const gateway = await prisma.gateway.create({ data: { ...body, farmId } })
    res.status(201).json({ gateway })
  }),
)

// PATCH /gateways/:id — rename, re-site, or take a gateway out of service.
const patchSchema = z.object({
  name: z.string().min(1).max(80).optional(),
  lat: z.number().optional(),
  lon: z.number().optional(),
  rangeM: z.number().int().min(100).max(20000).optional(),
  status: z.enum(['online', 'offline', 'provisioned']).optional(),
})
gatewaysRouter.patch(
  '/:id',
  requireRole('super_admin', 'farm_owner'),
  validate({ params: z.object({ id: z.string() }), body: patchSchema }),
  asyncHandler(async (req, res) => {
    const farmId = scopedFarmId(req)
    const existing = await prisma.gateway.findFirst({ where: { id: req.params.id, farmId } })
    if (!existing) throw notFound('Gateway not found')
    const gateway = await prisma.gateway.update({
      where: { id: req.params.id },
      data: req.body as z.infer<typeof patchSchema>,
    })
    res.json({ gateway })
  }),
)
