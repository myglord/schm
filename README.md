# SCHM — Smart Cattle Health Monitoring

AI + IoT platform for pre-clinical FMD (foot-and-mouth disease) detection in
cattle herds. This is a monorepo with a cleanly separated frontend and backend.

```
schm/
├─ client/   → React + Vite + TypeScript frontend (landing site + console + 3D digital twin)
└─ server/   → Node + Express + Postgres API (auth, herd, IoT ingestion, ML, billing) + WebSocket
```

## Run it (two terminals)

**1 — Backend** (`server/`):

```bash
cd server
cp .env.example .env
npm install
npm run db:up            # Postgres in Docker (host port 5433)
npx prisma migrate deploy
npm run train            # train the ML classifier
npm run seed             # demo users + herd (real dataset) + IoT devices
npm run dev              # API on http://localhost:4000  (+ WebSocket /realtime)
```

**2 — Frontend** (`client/`):

```bash
cd client
npm install
npm run dev              # app on http://localhost:5173
```

The client proxies `/api` and `/realtime` to the backend (see `client/vite.config.ts`),
so no CORS setup is needed in dev.

## Authentication

JWT-based. The client stores an access + refresh token pair (`client/src/lib/api.ts`),
attaches the bearer token to every request, and transparently refreshes on 401.
Console routes are gated by `<Protected>`; role-based access control is enforced
on the server for every endpoint.

Demo accounts (password `demo123`): `mmyglord3@gmail.com` (owner), `vet@schm.in`,
`staff@schm.in`, `admin@schm.in` (super admin), `research@schm.in`.

## Realtime digital twin

The 3D digital twin and the whole console subscribe to the backend WebSocket
(`/realtime`). Sensor collars (or the built-in / standalone simulator) push
telemetry through the ingestion pipeline, which recomputes risk, runs ML
inference, raises alerts, and **broadcasts every reading** to connected clients —
so the twin animates live, server-pushed data.

See [`server/README.md`](server/README.md) for the full API surface, the ML
pipeline, and the IoT device simulation.
