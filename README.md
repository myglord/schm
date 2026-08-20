# SCHM — Smart Cattle Health Monitoring

A working implementation of **SCHMF** — the *Smart Cattle Health Monitoring
Framework* for preclinical foot-and-mouth disease surveillance — wrapped in a
production-shaped SaaS console.

```
schm/
├─ client/   → React + Vite + TypeScript (landing site · console · 3D digital twin)
└─ server/   → Node + Express + Postgres (SCHMF pipeline · auth · IoT · billing) + WebSocket
```

The five layers of the framework are all real code, not diagrams:

| Layer | What it does |
|---|---|
| **1 · Data Acquisition** | 13 sensor channels — physiological (temp, HR, HRV, respiration, rumen), behavioural (activity, feeding, steps, GPS), environmental (ambient temp, humidity, ammonia, air quality) |
| **2 · Communication** | BLE → collar node → LoRaWAN → farm gateway → cellular/satellite. Real store-and-forward through gateway outages, edge filtering on-collar, LoRa duty-cycle accounting |
| **3 · Preprocessing** | Kalman-filter imputation → THI environmental compensation → IQR outlier gate → EWMA smoothing, then the paper's 8 engineered features |
| **4 · Intelligence** | An LSTM autoencoder and an Isolation Forest, both written from scratch in TypeScript and trained on healthy animals only, calibrated and fused |
| **5 · Decision Support** | Normal / Moderate / High / Critical ladder with data-fitted thresholds, escalation-triggered alerts, dashboard / mobile / SMS dispatch |

**→ [`server/docs/SCHMF.md`](server/docs/SCHMF.md)** maps every paper section to
code and reports what the implementation actually measured.

---

## Measured results

`npm run evaluate` — 200 unseen animals, half infected, disjoint from both
training and threshold calibration:

| | |
|---|---|
| Accuracy · Precision · Recall · F1 | 0.985 · 0.980 · 0.990 · 0.985 |
| Preclinical detection | 99 / 100 infected animals |
| Median early warning | 23 h at the Moderate band, 10 h at High |
| False alarms | 2 % of healthy animals · 0.78 alarming epochs per 100 healthy animal-days |

An animal only counts as detected if the alert fires **at or before** clinical
onset — a late alert is scored as a miss, because a stockman would already have
seen the animal.

Two results worth reading before quoting any of the above:

- **The paper's 48–72 h early-warning claim is not reproduced.** This
  implementation achieves a median 23 h, with 17 % of animals warned ≥48 h
  ahead. The full threshold sweep showing the lead-time / false-alarm trade is
  in the docs.
- **These are simulation results.** No public dataset of FMD-labelled cattle
  *vitals* exists, so the disease trajectory is generated from
  literature-parameterised physiology (cited constants: pyrexia 39.4–41 °C,
  rumination −60.91 %, NRC-1971 THI). Animals' healthy baselines *are* drawn
  from a real dataset, but the figures measure recovery of a known signature
  under realistic noise, dropout, sensor faults and weather — **not** clinical
  validation.

### On the real data

`npm run validate:real` audits the public datasets shipped in the repo. Two
things it found are worth knowing before citing anything:

- The 15,000-row "real healthy baseline" has **all four channels mutually
  uncorrelated** (largest |r| = 0.027) while 14 % of rows are febrile. Real
  physiology is coupled, so those are not real joint observations — the
  marginals are plausibly real, the rows are not. They are used only for
  per-animal baseline *dispersion*, which is 3–4× wider than the ranges
  originally hard-coded, and adopting it is what made the multi-model fusion
  measurably beat both of its components.
- The disease dataset has **2 Foot-and-Mouth rows, identical to each other**,
  neither recording lameness or skin lesions. On the two channels the files
  share, an Isolation Forest trained only on healthy rows separates real
  diseased from real healthy cattle at **ROC-AUC 0.787** — a genuine external
  signal, but not FMD detection and not preclinical.

---

## Run it (two terminals)

**1 — Backend** (`server/`):

```bash
cd server
cp .env.example .env
npm install
npm run db:up            # Postgres in Docker (host port 5433)
npx prisma migrate deploy
npm run validate:real    # optional — audit the public datasets
npm run train            # classifier + LSTM-AE + Isolation Forest, then calibrate (~2 min)
npm run seed             # demo users + herd + LoRaWAN gateways + IoT collars
npm run evaluate         # optional — runs the paper's §IV experiment
npm run dev              # API on http://localhost:4000  (+ WebSocket /realtime)
```

**2 — Frontend** (`client/`):

```bash
cd client
npm install
npm run dev              # app on http://localhost:5173
```

The client proxies `/api` and `/realtime` to the backend, so no CORS setup is
needed in dev.

Demo accounts (password `demo123`): `mmyglord3@gmail.com` (owner), `vet@schm.in`,
`staff@schm.in`, `admin@schm.in` (super admin), `research@schm.in`.

---

## What to look at in the console

- **AI Lab → Framework** — the five layers, rendered live from the running
  server rather than hard-coded, so it cannot go stale
- **AI Lab → Evaluation** — the §IV metrics, ablations and threshold sweep
- **AI Lab → Pipeline trace** — pick an animal and replay all five layers over
  its stored history: what preprocessing changed, the 8 features against their
  healthy reference, both detector scores, and the band that resulted. This is
  the audit trail behind any alert
- **Network** — the communication layer: gateways, link quality, spreading-factor
  mix, store-and-forward backlog, duty-cycle headroom
- **Digital Twin** — the herd in 3D, coloured and pulsing by risk band, animating
  on server-pushed telemetry

---

## Modelling stack

Everything is **pure TypeScript** — the LSTM autoencoder (forward pass,
backpropagation through time and Adam), the Isolation Forest, the Kalman
filters. No Python service, no native build step, no inference server. Training
takes about two minutes and is fully deterministic.

The autoencoder's hand-derived gradients are checked against central finite
differences across all six parameter tensors; worst relative error 1.4 × 10⁻⁵.

See [`server/README.md`](server/README.md) for the API surface and
[`server/docs/SCHMF.md`](server/docs/SCHMF.md) for the framework in detail.
