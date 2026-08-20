# SCHM Backend

Backend for **SCHM — Smart Cattle Health Monitoring**: an AI + IoT platform for
pre-clinical FMD (foot-and-mouth disease) detection in cattle herds.

**Stack:** Node + Express + TypeScript · PostgreSQL + Prisma · JWT auth ·
WebSocket live telemetry · an LSTM autoencoder and Isolation Forest written from
scratch in TypeScript · a simulated LoRaWAN collar fleet.

The backend implements the **SCHMF** five-layer framework from the research
paper end to end:

| Layer | Scope | Code |
|-------|-------|------|
| 1 · Data Acquisition | 13 physiological / behavioural / environmental channels | `src/domain/telemetry.ts` |
| 2 · Communication | Gateways, BLE/LoRaWAN link state, store-and-forward, duty cycle | `src/modules/gateways/` |
| 3 · Preprocessing | Kalman imputation → THI compensation → IQR gate → EWMA, then 8 engineered features | `src/domain/preprocess.ts`, `features.ts` |
| 4 · Intelligence | LSTM autoencoder + Isolation Forest, calibrated and fused | `src/modules/ai/` |
| 5 · Decision Support | Four-band risk ladder, escalation alerts, multi-channel dispatch | `src/modules/alerts/notify.ts` |

**→ [`docs/SCHMF.md`](docs/SCHMF.md) is the main document**: how each paper
section maps to code, and what the evaluation actually measured (including where
it falls short of the paper's headline claim).

The surrounding SaaS — auth, RBAC, billing, reports, admin — was built in five
earlier phases and is unchanged.

---

## Quick start

```bash
cd server
cp .env.example .env
npm install
npm run db:up            # start Postgres in Docker (host port 5433)
npm run prisma:generate
npx prisma migrate deploy
npm run train            # classifier + LSTM-AE + Isolation Forest, then calibrate (~2 min)
npm run seed             # demo users + herd + LoRaWAN gateways + IoT collars
npm run evaluate         # optional: run the paper's §IV experiment (~1 min)
npm run dev              # API on http://localhost:4000
```

`npm run train` chains three stages, each runnable on its own:

| Script | What it does |
|---|---|
| `npm run train:classifier` | Logistic-regression per-reading classifier → `model.weights.json` |
| `npm run train:schmf` | LSTM autoencoder + Isolation Forest on **healthy animals only** → `schmf.model.json` |
| `npm run calibrate` | Fits the fusion weights α/β and the four band thresholds on a cohort disjoint from the evaluation set |
| `npm run evaluate` | §IV: accuracy, precision, recall, F1, detection delay, false-alarm rate |
| `npm run validate:real` | Audits the public datasets and runs a two-channel external test on real diseased vs real healthy cattle |

Everything is pure TypeScript and deterministic — no Python service, no native
build step.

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

### IoT devices, gateways & ingestion
- `GET  /devices` · `POST /devices` (returns key once) · `POST /devices/:id/rotate-key`
- `GET  /gateways` · `POST /gateways` · `PATCH /gateways/:id`
- `GET  /gateways/network` — link quality, spreading-factor mix, store-and-forward backlog, duty-cycle headroom
- `POST /ingest/telemetry` — **device-key auth** (`X-Device-Key`), single reading.
  Every sensor channel is optional: a collar sends what it measured and omits
  the rest, and the Kalman filter reconstructs the gaps.
- `POST /ingest/telemetry/batch` — store-and-forward replay, re-ordered by timestamp

### AI / SCHMF
- `GET  /ai/architecture` — the whole five-layer framework, read live from the modules that enforce it
- `GET  /ai/schmf` — Intelligence Layer model card (architecture, fusion weights, calibration)
- `GET  /ai/evaluation` — the §IV results from `npm run evaluate`
- `GET  /ai/model` — the supervised per-reading classifier that runs alongside
- `POST /ai/predict` — score a hypothetical reading (clinical index + explanation + THI context)
- `GET  /ai/animals/:id` — assessment of an animal's latest reading
- `GET  /ai/animals/:id/pipeline` — **replay all five layers** over stored history: preprocessing trace, the 8 features against their healthy reference, both detector scores, and the band. This is the audit trail behind any alert.
- `GET  /ai/animals/:id/forecast` — EWMA + trend risk projection

### Billing
- `GET  /billing/plans` (public) · `GET /billing/subscription` · `GET /billing/invoices`
- `POST /billing/checkout` — mock Razorpay order · `POST /billing/confirm` — activate + invoice

### Reports · Admin
- `GET  /reports` · `GET /reports/:id` · `POST /reports/generate` (weekly/monthly/health/disease/economic)
- `GET  /admin/farms` · `GET /admin/stats` — super_admin only

### Real-time
- `WS /realtime?token=<accessToken>` — live `vitals` / `alert` / `notification` / `trend` / `device` / `gateway` events, scoped per farm.

---

## The models — how they actually work

Full detail in **[`docs/SCHMF.md`](docs/SCHMF.md)**. In brief:

### Intelligence Layer (`schmf.model.json`)

Two complementary detectors, both **trained on healthy animals only** — the
models never see a case of FMD, so they cannot have memorised the disease
signature. Disease appears for the first time at test time.

- **LSTM autoencoder** — 24 feature vectors → 16-d latent → reconstruction.
  Learns the *temporal shape* of healthy physiology, so it fires on a slow
  prodromal drift that never leaves the normal range at any single instant.
  Forward pass, BPTT and Adam are hand-written in `src/modules/ai/lstm.ts`;
  the gradients are verified against finite differences (worst relative error
  1.4 × 10⁻⁵).
- **Isolation Forest** — Liu, Ting & Zhou (2008), implemented exactly. Scores a
  single feature vector, so it catches an animal that is simply somewhere no
  healthy animal has been — including presentations the autoencoder was never
  trained on.

Both scores are mapped through the healthy population's own distribution before
fusion (0 at the healthy median, 0.5 at the 99th percentile), because a mean
squared error and a path-length ratio are otherwise not addable.

`S = α·S_lstm + β·S_iforest`. The paper leaves α and β unspecified, so
`npm run calibrate` **fits them** rather than asserting values — currently
α = 0.3, β = 0.7. The banded score is then an EWMA over epochs, which is what keeps
the false-alarm rate liveable.

### Band thresholds are fitted too

Normal / Moderate / High / Critical each prescribe a different action, so each
is placed at a different point on the curve: Moderate at a false-alarm ceiling,
High at peak F1, Critical at the median score an infected animal reaches at
clinical onset. Fitted on a cohort disjoint from the evaluation set.

### Measured results (`npm run evaluate`, 200 unseen animals)

| | |
|---|---|
| Accuracy / Precision / Recall / F1 | 0.985 / 0.980 / 0.990 / 0.985 |
| Preclinical detection | 99/100 infected animals |
| Median early warning | 23 h (Moderate band), 10 h (High) |
| False alarms | 2 % of healthy animals · 0.78 alarming epochs per 100 healthy animal-days |

> **The paper's 48–72 h claim is not reproduced.** This implementation gets a
> median 23 h of warning, with 17 % of animals warned ≥48 h ahead. It is
> reported as measured, with the full threshold sweep, in `docs/SCHMF.md`.

> **Fusion beats both components — once the herd is realistic.** With
> hard-coded baselines the Isolation Forest alone won on F1. Grounding
> per-animal baselines in the real dataset's (3–4× wider) dispersion reversed
> that. Run `npm run validate:real` for the data audit behind this.

> **These are simulation results.** No public dataset of FMD-labelled cattle
> *vitals* exists, so the disease trajectory is generated from
> literature-parameterised physiology. The figures measure recovery of a known,
> cited signature under realistic noise, dropout, sensor faults and weather —
> **not** clinical validation. See `src/domain/fmd.ts`.

### The supervised classifier (`model.weights.json`)

A standardised logistic regression over `[temp, heart, resp, rumination]`,
trained on real healthy Kaggle rows versus literature-parameterised febrile
rows. It runs alongside the Intelligence Layer as a second opinion and needs no
history, so it also covers the 29-epoch warm-up before the sequence model can
score. Same caveat: the positive class is synthesised.

## The IoT simulation

Every telemetry sample — built-in simulator, out-of-process fleet, or a real
device POST — flows through **one pipeline**
(`src/modules/ingest/ingest.service.ts`) that runs all five layers in order.
A second ingestion path would eventually diverge, and the console would show two
different truths for the same animal.

- **Devices are first-class principals.** Each collar has its own API key (only
  a SHA-256 hash is stored; plaintext is shown once at provisioning).
- **`scripts/device-simulator.ts`** is a real out-of-process fleet: N collars,
  each with private disease state, its own radio link and its own flash buffer,
  POSTing over HTTP with no privileged access to the server. It exercises what
  the in-process simulator cannot:
  - **edge processing** — collars run their own IQR gate and EWMA, and *omit*
    channels they know are bad rather than zero-filling them
  - **store-and-forward** — gateway outages are buffered on-device and replayed
    in timestamp order (verified: 192 readings through repeated outages, zero
    lost)
  - **duty cycle** — 1 % airtime at SF10 permits ~51 frames/hour; the live
    reading always takes the first frame and the backlog drains with the rest

```bash
SIMULATOR_ENABLED=false npm run dev      # terminal 1: API without in-process sim
npm run devices                          # terminal 2: 48 collars POST to /ingest
```

Env flags: `INGEST_URL`, `INTERVAL_MS`, `FLEET_SIZE`, `OUTAGE_EVERY`,
`OUTAGE_LEN`. Keys come from `prisma/data/devices.keys.json` (written by the
seed, git-ignored).

### Compressed time

One tick is one *monitoring epoch* = one simulated hour, fired every second, so
a 14-day disease course plays out in about six minutes. The models are
indifferent: they count epochs, never wall-clock seconds, and were trained on
the same clock.

---

## Project layout

```
server/
├─ docs/SCHMF.md            # paper → code map + measured results  ← start here
├─ prisma/
│  ├─ schema.prisma         # users, farms, animals, vitals, alerts,
│  │                        #   devices, gateways, billing, reports
│  ├─ seed.ts               # demo users + stratified herd + gateways + collars
│  └─ data/                 # real datasets, generated keys, evaluation results
├─ scripts/
│  ├─ validate-real.ts      # real-data audit + partial external test
│  ├─ train.ts              # supervised classifier
│  ├─ train-schmf.ts        # LSTM autoencoder + Isolation Forest
│  ├─ calibrate-thresholds.ts # fusion weights + band thresholds
│  ├─ evaluate.ts           # §IV experiment
│  └─ device-simulator.ts   # standalone LoRaWAN collar fleet
├─ src/
│  ├─ domain/
│  │  ├─ telemetry.ts       # Layer 1 — sensors, physiology, risk bands
│  │  ├─ preprocess.ts      # Layer 3 — Kalman / THI / IQR / EWMA
│  │  ├─ features.ts        # Layer 3 — the 8 engineered features
│  │  └─ fmd.ts             # disease progression + cohort generation
│  ├─ modules/ai/
│  │  ├─ lstm.ts            # LSTM autoencoder (forward + BPTT + Adam)
│  │  ├─ iforest.ts         # Isolation Forest
│  │  ├─ schmf.ts           # Layer 4 — calibration, fusion, per-animal state
│  │  └─ model.ts           # supervised per-reading classifier
│  ├─ modules/alerts/notify.ts  # Layer 5 — escalation + channel dispatch
│  ├─ modules/gateways/     # Layer 2 — gateway registry + network health
│  ├─ realtime/             # WebSocket hub, ws server, in-process simulator
│  ├─ http/                 # errors, async, middleware (auth/rbac/validate/error)
│  └─ app.ts · router.ts · index.ts · env.ts · db.ts · logger.ts
```

---

## Environment

See `.env.example`. Key vars: `DATABASE_URL`, `JWT_ACCESS_SECRET`,
`JWT_REFRESH_SECRET`, `CORS_ORIGINS`, `SIMULATOR_ENABLED`, `SIMULATOR_INTERVAL_MS`.
