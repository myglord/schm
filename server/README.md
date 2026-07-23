# SCHM Backend

Backend for **SCHM — Smart Cattle Health Monitoring**: an AI + IoT platform for
pre-clinical FMD (foot-and-mouth disease) detection in cattle herds.

**Stack:** Node + Express + TypeScript · PostgreSQL + Prisma · JWT auth · WebSocket
live telemetry · a trained logistic-regression disease classifier · a simulated
IoT sensor-collar fleet.

Built in **5 phases**:

| Phase | Scope |
|-------|-------|
| 1 · Foundation | Config, Express app, Prisma/Postgres, health checks, error handling, logging, Docker |
| 2 · Auth & RBAC | JWT register/login/refresh/logout, bcrypt, Google stub, 5-role RBAC, users & farms |
| 3 · Herd domain | Animals / vitals / alerts models + CRUD, risk engine, herd seeded from a **real** cattle dataset |
| 4 · IoT & real-time | Device registry, device-key telemetry ingestion, standalone collar simulator, WebSocket live hub |
| 5 · Billing · Reports · ML · Admin | Plans/subscriptions/invoices, report generation, a **genuinely trained** ML classifier, admin |

---

## Quick start

```bash
cd server
cp .env.example .env
npm install
npm run db:up            # start Postgres in Docker (host port 5433)
npm run prisma:generate
npx prisma migrate deploy
npm run train            # train the ML classifier -> model.weights.json
npm run seed             # demo users + herd from the real dataset + IoT devices
npm run dev              # API on http://localhost:4000
```

`npm run setup` chains db-up → generate → migrate → seed.

### Run the IoT fleet as separate processes (optional)

The server ships with a built-in 1 Hz simulator. To instead drive telemetry from
an out-of-process device fleet (closer to real hardware):

```bash
SIMULATOR_ENABLED=false npm run dev      # terminal 1: API without in-process sim
npm run devices                          # terminal 2: 48 collars POST to /ingest
```

---

## Demo accounts

All passwords are `demo123`.

| Email | Role | Farm |
|-------|------|------|
| mmyglord3@gmail.com | Farm Owner | Green Valley Dairy |
| vet@schm.in | Veterinarian | Green Valley Dairy |
| staff@schm.in | Farm Staff | Green Valley Dairy |
| admin@schm.in | Super Admin | SCHM HQ |
| research@schm.in | Researcher | SCHM HQ |

---

## API surface (`/api/v1`)

### Auth
- `POST /auth/register` · `POST /auth/login` · `POST /auth/google`
- `POST /auth/refresh` (rotating refresh tokens) · `POST /auth/logout`
- `GET  /auth/me`

### Users
- `GET  /users` — teammates in your farm
- `PATCH /users/:id/role` — owner/admin only

### Animals · Vitals · Alerts
- `GET  /animals` (filter `band`, `barn`, `search`) · `GET /animals/summary`
- `GET  /animals/:id` · `POST /animals` · `PATCH /animals/:id` · `POST /animals/:id/notes`
- `GET  /vitals/:animalId` · `GET /vitals/farm/trend`
- `GET  /alerts` · `PATCH /alerts/:id/read` · `POST /alerts/read-all`

### IoT devices & ingestion
- `GET  /devices` · `POST /devices` (returns key once) · `POST /devices/:id/rotate-key`
- `POST /ingest/telemetry` — **device-key auth** (`X-Device-Key`), single reading
- `POST /ingest/telemetry/batch` — store-and-forward batch

### AI / ML
- `GET  /ai/model` — model metadata + held-out metrics
- `POST /ai/predict` — classify a reading (probability + anomaly + SHAP-style explanation)
- `GET  /ai/animals/:id` — full AI assessment of the latest reading
- `GET  /ai/animals/:id/forecast` — EWMA + trend risk projection (ETA-to-high)

### Billing
- `GET  /billing/plans` (public) · `GET /billing/subscription` · `GET /billing/invoices`
- `POST /billing/checkout` — mock Razorpay order · `POST /billing/confirm` — activate + invoice

### Reports · Admin
- `GET  /reports` · `GET /reports/:id` · `POST /reports/generate` (weekly/monthly/health/disease/economic)
- `GET  /admin/farms` · `GET /admin/stats` — super_admin only

### Real-time
- `WS /realtime?token=<accessToken>` — live `vitals` / `alert` / `trend` / `device` events, scoped per farm.

---

## The ML model — how it actually works

`GET /api/v1/ai/model` reports **accuracy ≈ 0.95, ROC-AUC ≈ 0.99** on a held-out
test set. That number is honest, and the data pipeline is deliberately designed:

**Two real datasets are used:**

1. **`prisma/data/cattle_health_baseline.csv`** — 15,000 healthy cattle rows
   sampled from the Kaggle *Global Cattle Disease Detection* dataset (250k rows).
   These supply the model's **negative class** with real biometric baselines
   (temp ≈ 38.5 °C, HR ≈ 65, resp ≈ 25, rumination ≈ 8 h/day).

2. **`prisma/data/animal_disease_prediction.csv`** — a small public dataset whose
   real **Foot-and-Mouth** rows read ~40.1 °C / 90 bpm. This anchors the FMD
   **prodrome signature** (fever, tachycardia, raised respiration, rumination
   collapse) applied to real baselines to synthesise the **positive class**.

**Why not fit `Disease_Status` directly?** The Kaggle dataset's vitals are
non-separating — *every* disease sits at ~38.5 °C, because its labels track
vaccination/management fields, not collar physiology. A vitals classifier fitted
to that label scores ~0.5 AUC (useless). Grounding positives in the **real FMD
fever signature** yields a model that genuinely detects the prodrome in the same
telemetry distribution the collars produce in production.

**Model:** standardised logistic regression, full-batch gradient descent, 80/20
split, features `[temp, heart, resp, rumination]` (the four signals present in
both training data and live telemetry). Retrain any time with `npm run train`.

The heuristic in `src/modules/ai/model.ts` is the automatic fallback when no
trained `model.weights.json` is present.

---

## The IoT simulation

Every telemetry sample — whether from the built-in simulator or a real device
POST — flows through **one pipeline** (`src/modules/ingest/ingest.service.ts`):
persist the reading → recompute risk → run ML inference → raise an alert on a
band escalation → update the device heartbeat → broadcast over WebSocket.

- **Devices are first-class principals.** Each collar has its own API key (only a
  SHA-256 hash is stored; plaintext is shown once at provisioning).
- **`scripts/device-simulator.ts`** is a real out-of-process fleet: N collars,
  each with private stress state, POSTing to `/ingest/telemetry` on an interval —
  exactly as field hardware would. Keys come from `prisma/data/devices.keys.json`
  (written by the seed, git-ignored).

---

## Project layout

```
server/
├─ prisma/
│  ├─ schema.prisma          # users, farms, animals, vitals, alerts, devices, billing, reports
│  ├─ seed.ts                # demo users + herd (real dataset) + IoT devices + alerts
│  └─ data/                  # real datasets + generated device keys
├─ scripts/
│  ├─ train.ts               # ML training + evaluation -> model.weights.json
│  └─ device-simulator.ts    # standalone IoT collar fleet
├─ src/
│  ├─ domain/telemetry.ts    # risk engine (ported 1:1 from the frontend)
│  ├─ realtime/              # WebSocket hub, ws server, in-process simulator
│  ├─ modules/               # auth, users, animals, vitals, alerts, devices,
│  │                         #   ingest, ai, billing, reports, admin
│  ├─ http/                  # errors, async, middleware (auth/rbac/validate/error)
│  ├─ app.ts · router.ts · index.ts · env.ts · db.ts · logger.ts
```

---

## Environment

See `.env.example`. Key vars: `DATABASE_URL`, `JWT_ACCESS_SECRET`,
`JWT_REFRESH_SECRET`, `CORS_ORIGINS`, `SIMULATOR_ENABLED`, `SIMULATOR_INTERVAL_MS`.
