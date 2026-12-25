# Krikbuzz Live

**Follow a simulated T20 match ball by ball, predict the next over and ask the scorebook what just happened.**

[Quick start](#quick-start) · [Architecture](#architecture) · [Replay](#how-a-reconnecting-fan-gets-missed-balls) · [AI guardrails](#how-commentary-stays-true-to-the-score) · [Capacity](#what-breaks-first-at-100000-fans) · [Tests](#verification)

![Krikbuzz match centre with live score, delivery history and fan tools](docs/phase7/desktop.png)

[Mobile preview](docs/phase7/mobile.png) · [Demo walkthrough](docs/DEMO.md) · [API contract](docs/API_CONTRACT.md)

Krikbuzz simulates the **Harbour Hawks vs Valley Comets**. The match runs even when nobody is watching. Each delivery has a permanent sequence number, so a fan arriving late or returning after a network drop can catch up. PostgreSQL stores the score, Redis signals changes, and a separate worker adds commentary after the ball is committed.

| What you can do | Where to start |
| --- | --- |
| Watch a match, inspect a scorecard and explore scoring trends | [Match centre](docs/MATCH_CENTRE.md) |
| Predict an over before it locks and follow the standings | [Predictions and settlement](docs/PREDICTIONS.md) |
| Post moderated messages and ask questions about the current match | [Fan chat](docs/CHAT.md) · [Ask the Match](docs/AI.md) |
| Revisit an offline scorecard or opt into wicket alerts | [PWA and notifications](docs/PWA.md) |
| Run gateways, inspect operations and manage access | [Deployment](docs/DEPLOYMENT.md) · [Account setup](docs/PROVIDERS.md) |

## Free deployment

[Deploy the web app, WebSocket API and worker together](docs/FREE_HOSTING.md) using the included Render Blueprint. Upload the repository without .env or local logs.

## Quick start

Use **Node.js 24**, **pnpm 11.25.0** and a terminal at the repository root. The commands below use PowerShell. For a fresh local database, start Docker Desktop with Linux containers. If you already have a working database and an initialized `.env`, skip provisioning, migration and seeding unless you have pending migrations.

### 1. Install and configure

```powershell
pnpm install --frozen-lockfile
node scripts/setup.mjs
```

The setup script creates a private `.env` with random database, Redis and JWT secrets. It refuses to overwrite an existing file. Set `ADMIN_EMAIL` and a unique `ADMIN_PASSWORD` of 12–128 characters before seeding. Never commit `.env` or put credentials in `VITE_` settings.

Choose **one** infrastructure option.

- **Local Docker** — Run `docker compose up -d --wait`. PostgreSQL listens on `127.0.0.1:5432` and Redis on `127.0.0.1:16379`.
- **Supabase and Upstash** — Set `DATABASE_URL` to the transaction pooler on port 6543, `DIRECT_URL` to the session pooler on 5432 and `REDIS_URL` to the Upstash `rediss://` connection string. Include `sslmode=verify-full&sslrootcert=supabase-ca.crt` in both PostgreSQL query strings. Run from the root so the certificate resolves. Use a dedicated project and review [provider settings](docs/PROVIDERS.md).

### 2. Build and initialize

```powershell
pnpm build
pnpm check:phase1
pnpm test:infra
pnpm db:migrate
pnpm db:seed
```

`test:infra` checks PostgreSQL and Redis connectivity. `db:seed` creates or verifies the initial owner. Changing an email in `.env` does not promote an existing fan. Only the owner can grant and revoke match operations access.

### 3. Run in three terminals

| Terminal | Command | Purpose |
| --- | --- | --- |
| 1 | `pnpm start` | HTTP API, WebSockets and simulator |
| 2 | `pnpm worker` | Legacy commentary recovery, innings recaps and push jobs |
| 3 | `pnpm web` | React development server |

Open [localhost:5173](http://localhost:5173). Check [health](http://localhost:4000/api/health) for the process and [readiness](http://localhost:4000/api/ready) for its dependencies. Stop each process with Ctrl+C. Run `pnpm build` and restart the affected process after backend changes.

**No model key is required to watch a match.** Without inference the simulator selects a factual line immediately. Fan chat requires a successful moderation check. To enable Groq, follow the [provider and quota guide](docs/AI.md). Stop the simulator and worker when idle to conserve cloud quotas.

## Architecture

```mermaid
flowchart LR
    UI["React match centre"] -->|HTTP| API["API and WebSocket gateways"]
    API -->|WebSocket events| UI
    SIM["T20 simulator"] -->|One transaction per delivery| PG[("PostgreSQL")]
    API <-->|Snapshots, replay and fan actions| PG
    PG -->|Committed outbox| Relay["Outbox relay"]
    Relay -->|Wake-up signals| Redis[("Redis")]
    Redis -->|Pub/Sub| API
    Worker["BullMQ worker"] <-->|Recaps and legacy backfill| PG
    Worker <-->|Jobs and quotas| Redis
    Worker <-->|Recaps| Model["Groq"]
    API <-->|Background tone selection| Model
```

With the Supabase transaction pooler on port 6543, the [writer](apps/api/src/cricket/atomic.ts) submits a proposed delivery to a [single database function](prisma/migrations/202612250006_delivery/migration.sql). It rejects stale sequences, rechecks the cutoff under lock, and commits before the gateway notifies sockets. The gateway keeps the last 128 local deliveries for fast sending and repairs gaps from PostgreSQL. Set `KB_ATOMIC_DELIVERY=true` to exercise this path on a local database after migrations. The regular local writer remains supported.

The [engine](apps/api/src/cricket/engine.ts) computes the next state. The [store](apps/api/src/cricket/store.ts) locks the match row and commits the ball, score, player statistics, prediction updates and outbox records together. A rollback leaves no delivery for fans to see. The [worker](apps/api/src/ai/jobs.ts) reads committed outcomes independently, so a model timeout never holds the scoring transaction open.

### How a reconnecting fan gets missed balls

Suppose a fan last applied delivery **417**. The match reaches **421** while their train passes through a tunnel.

1. The [feed client](packages/shared/src/feed.ts) reconnects with `/ws?matchId=demo&since=417&sync=1`. Retries use randomized backoff. A fresh page starts with the HTTP snapshot’s `lastSeq`.
2. The [gateway](apps/api/src/websocket/hub.ts) registers the socket and reads the committed head. [Replay](apps/api/src/websocket/replay.ts) fetches **418, 419, 420, 421** in sequence from PostgreSQL, up to 128 deliveries per page.
3. If **422** arrives during replay, the gateway raises the target. The same ordered loop sends it after 421. The browser ignores duplicates and reconnects on a gap. It marks the connection live only when `synced.through` matches its cursor.
4. Redis wakes gateways quickly. A 350 ms database check also catches missed notifications. Live balls carry their own commentary. The HTTP snapshot also includes the same latest delivery, so the score and its line render together even while earlier history loads.

A slow socket gets its own backpressure handling. Above 256 KiB buffered, the gateway pauses that peer. If the buffer stays high for about two seconds it closes the connection with code 1013 so the fan can resume later.

### How commentary stays true to the score

At **154/6**, chasing **158**, the difference between a dot and a boundary is the story. These are illustrative calls from the commentary templates.

> A precious dot for Rao! 4 needed off 1 ball! 154/6 after 19.5 overs.
>
> Four! Mira finds the rope! That wins it! The chase is over. 158/6 after 20.0 overs.

The model sets two tone choices for each of 19 cricket situations. The worker reuses that guide for six hours, composing a fresh factual line for every delivery. The server supplies every statistic.

| Feature | Model can choose | Server controls |
| --- | --- | --- |
| Ball commentary | Primary and alternate tones for each situation | Batter, bowler, outcome, score, target, balls remaining and match result |
| Innings recap | Two distinct highlights | Final score and facts computed from the completed innings |
| Ask the Match | An approved question category | Query parameters, read-only match snapshot, calculations and answer text |

The [commentary builder](apps/api/src/ai/phrases.ts) uses the previous ball from the same innings and the first-innings total from the same cycle. The [style validator](apps/api/src/ai/style.ts) checks every primary and alternate pair. The [live renderer](apps/api/src/ai/live.ts) uses a cached tone or immediately chooses a local line. Only a validated index from 0 to 2 can select a phrase. Extra fields, prose, missing selections and invalid indexes fail validation. No model-generated text goes directly into the scorebook.

The worker retries legacy unannotated deliveries up to three times. New deliveries never wait for the model or queue. The pooled simulator targets 2.82 seconds per delivery to allow time for database and network variation within the three-second goal. The model can still choose an awkward tone or misclassify a question. The [question router](apps/api/src/ai/ask.ts) narrows that risk with rules and refuses unsupported requests.

### What breaks first at 100,000 fans?

**The current gateway rejects its 10,001st concurrent connection.** Host or proxy limits can intervene earlier. Ten perfectly balanced gateways would have no headroom at 100,000 sockets. The local benchmark below reached 200 clients. The following numbers are projections for one hot match.

| Assumption | Load | First change to test |
| --- | --- | --- |
| One 1,000-byte delivery every 3 seconds | 100 MB per delivery, about 267 Mbps average or 4 Gbps to finish in 200 ms | Split fan-out across gateways and measure send queues |
| Two HTTP refetches per fan per delivery | About 66,700 requests/s | Apply events in the browser and cache shared public snapshots |
| 20,000 reconnects over 5 seconds, 30 missed balls each | 4,000 upgrades/s and 120,000 replayed balls/s | Cache serialized replay pages and spread retries |
| 10% predict in the final second | 10,000 requests competing at the cutoff | Measure pool waits and lock duration while preserving the cutoff |
| 1% send one chat message per minute | About 17 moderation requests/s | Isolate chat capacity and preserve the score feed during throttling |

The assumed three-second cadence is a sizing example. Actual load depends on the observed delivery interval. The free AI budget can run out long before the socket limit. Monitor rejected upgrades, event-loop lag, queued bytes, database pool waits and end-to-end p95 before adding capacity. [Full sizing model](docs/CAPACITY.md)

## Verification

[P1 results and deployment status](docs/P1_VERIFICATION.md) · [M1–M7 baseline](docs/P0_VERIFICATION.md) · [50-client measurement](docs/p0-live.json)

The [two-gateway tests](docs/SCALING.md#local-phase-8-results) ran locally with a Redis interruption and a writer failure. The latency window measures database transaction start to client receipt and excludes replay.

| Concurrent clients | Verified ball frames | Live p95 | Writer takeover | Replayed balls |
| ---: | ---: | ---: | ---: | ---: |
| [50](docs/scale-50.json) | 1,650 | 370 ms | 556 ms | 100 |
| [100](docs/scale-100.json) | 3,300 | 357 ms | 539 ms | 200 |
| [200](docs/scale-200.json) | 6,600 | 393 ms | 440 ms | 400 |

Across those runs all **11,550 expected ball frames** matched PostgreSQL, with no missing, duplicate or out-of-order deliveries. These are recorded local results. Internet latency, TLS and full browser rendering require separate measurement.

| Command | Coverage |
| --- | --- |
| `pnpm check` | Prisma generation, lint, strict TypeScript, unit tests and production web build |
| `pnpm test:infra` | PostgreSQL query and Redis ping |
| `pnpm test:ai` | Worker retries, factual answers and fallback with controlled providers |
| `pnpm test:ws` | WebSocket delivery and replay |
| `pnpm test:scale 100` | Two gateways, Redis disruption, writer failure and reconnects |

Use disposable **local** PostgreSQL and Redis for integration and load tests. See [testing instructions](docs/TESTING.md), [release evidence](docs/release/README.md) and the [CI workflow](.github/workflows/ci.yml).

## Contributing

Start with the [architecture](docs/ARCHITECTURE.md) and [API contract](docs/API_CONTRACT.md). The web app lives in [apps/web](apps/web), server and worker in [apps/api](apps/api), and shared schemas and feed logic in [packages/shared](packages/shared). Database changes belong in [Prisma migrations](prisma/migrations).

For a change to scoring, include a deterministic example. For a replay change, test a disconnect during a delivery. For commentary, cover both model selection and fallback. Run `pnpm check` and include the relevant integration results in your pull request.
