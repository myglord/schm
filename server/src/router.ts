import { Router } from 'express'
import { authRouter } from './modules/auth/auth.routes.js'
import { usersRouter } from './modules/users/users.routes.js'
import { farmsRouter } from './modules/farms/farms.routes.js'
import { animalsRouter } from './modules/animals/animals.routes.js'
import { vitalsRouter } from './modules/vitals/vitals.routes.js'
import { alertsRouter } from './modules/alerts/alerts.routes.js'
import { devicesRouter } from './modules/devices/devices.routes.js'
import { gatewaysRouter } from './modules/gateways/gateways.routes.js'
import { ingestRouter } from './modules/ingest/ingest.routes.js'
import { aiRouter } from './modules/ai/ai.routes.js'
import { billingRouter } from './modules/billing/billing.routes.js'
import { reportsRouter } from './modules/reports/reports.routes.js'
import { adminRouter } from './modules/admin/admin.routes.js'

/**
 * API v1 aggregate router. Module routers are mounted here as each phase lands.
 */
export const apiRouter = Router()

apiRouter.get('/', (_req, res) => {
  res.json({
    name: 'SCHM API',
    version: 'v1',
    docs: '/api/v1 — auth, users, farms, animals, vitals, alerts, devices, gateways, ingest, ai, billing, reports, admin',
  })
})

apiRouter.use('/auth', authRouter) // Phase 2
apiRouter.use('/users', usersRouter) // Phase 2
apiRouter.use('/farms', farmsRouter) // Phase 2
apiRouter.use('/animals', animalsRouter) // Phase 3
apiRouter.use('/vitals', vitalsRouter) // Phase 3
apiRouter.use('/alerts', alertsRouter) // Phase 3
apiRouter.use('/devices', devicesRouter) // Phase 4
apiRouter.use('/gateways', gatewaysRouter) // SCHMF Layer 2
apiRouter.use('/ingest', ingestRouter) // Phase 4 (device-key auth)
apiRouter.use('/ai', aiRouter) // Phase 5
apiRouter.use('/billing', billingRouter) // Phase 5
apiRouter.use('/reports', reportsRouter) // Phase 5
apiRouter.use('/admin', adminRouter) // Phase 5
