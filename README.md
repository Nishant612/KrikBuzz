# Krikbuzz Live

**Follow a simulated T20 match ball by ball, predict the next over and ask the scorebook what just happened.**

[Quick start](#quick-start) · [Architecture](ARCHITECTURE.md) · [Test logins](#test-logins) · [Feature status](#feature-status) · [AI usage log](#ai-usage-log) · [Endpoints and tools](#required-endpoints-and-tool-names) · [Replay](#how-a-reconnecting-fan-gets-missed-balls) · [AI guardrails](#how-commentary-stays-true-to-the-score) · [Capacity](#what-breaks-first-at-100000-fans) · [Tests](#verification)

![Krikbuzz match centre with live score, delivery history and fan tools](docs/phase7/desktop.png)

[Mobile preview](docs/phase7/mobile.png) · [Demo walkthrough](docs/DEMO.md) · [API contract](docs/API_CONTRACT.md)

Krikbuzz simulates the **Harbour Hawks vs Valley Comets**. The simulator runs continuously while the host is awake. Each delivery has a permanent sequence number, so a fan arriving late or returning after a network drop can catch up. PostgreSQL stores the score, Redis signals changes, and a separate worker adds commentary after the ball is committed.

| What you can do | Where to start |
| --- | --- |
| Watch a match, inspect a scorecard and explore scoring trends | [Match centre](docs/MATCH_CENTRE.md) |
| Predict an over before it locks and follow the standings | [Predictions and settlement](docs/PREDICTIONS.md) |
| Post moderated messages and ask questions about the current match | [Fan chat](docs/CHAT.md) · [Ask the Match](docs/AI.md) |
| Revisit an offline scorecard or opt into wicket alerts | [PWA and notifications](docs/PWA.md) |
| Run gateways, inspect operations and manage access | [Deployment](docs/DEPLOYMENT.md) · [Account setup](docs/PROVIDERS.md) |

## Free deployment

[Submission checks and Render Docker instructions](docs/SUBMISSION.md)

[Deploy the web app, WebSocket API and worker together](docs/FREE_HOSTING.md) using the included Render Blueprint. Upload the repository without .env or local logs.

## Quick start

Use **Node.js 24**, **pnpm 11.25.0** and a terminal at the repository root. The commands below use PowerShell. For a fresh local database, start Docker Desktop with Linux containers. If you already have a working database and an initialized `.env`, skip provisioning, migration and seeding unless you have pending migrations.

### 1. Install and configure

```powershell
pnpm install --frozen-lockfile
node scripts/setup.mjs
```

Start with the tracked [`.env.example`](.env.example). The setup script reads this template and creates a private `.env` with random database, Redis and JWT secrets. It refuses to overwrite an existing file. Set `ADMIN_EMAIL` and a unique `ADMIN_PASSWORD` of 12–128 characters before seeding. Never commit `.env` or put credentials in `VITE_` settings.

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
| 2 | `pnpm worker` | Per-delivery commentary, innings recaps and push jobs |
| 3 | `pnpm web` | React development server |

Open [localhost:5173](http://localhost:5173). Check [health](http://localhost:4000/api/health) for the process and [readiness](http://localhost:4000/api/ready) for its dependencies. Stop each process with Ctrl+C. Run `pnpm build` and restart the affected process after backend changes.

**No model key is required to watch a match.** Without inference the simulator selects a factual line immediately. Fan chat requires a successful moderation check. To enable Groq, follow the [provider and quota guide](docs/AI.md). Stop the simulator and worker when idle to conserve cloud quotas.

## Test logins

Use a fresh **local** database for these checks. There is no shared password or pre-created public evaluator account.

| Access | How to sign in | What to verify |
| --- | --- | --- |
| Guest | Open the match without signing in. | Check that the score advances and Ask returns a grounded answer. |
| Fan | Choose **Sign in → Create account** or call `POST /api/auth/signup` with a display name, a unique address such as `fan@example.test` and a password you choose. Use the same credentials for login. | Predict an over, try a duplicate and confirm that the admin endpoint returns 403 with the fan token. |
| Admin | Set `ADMIN_EMAIL` and `ADMIN_PASSWORD` in your private local `.env` before running `pnpm db:seed`. Log in with that pair. | Call `POST /api/matches/demo/simulate` with the admin token and watch the feed. |

The example fan address is a signup example. Seeding creates or verifies the configured administrator and never upgrades an existing fan. For automated role checks, run `pnpm test:auth` against seeded local services.

## Feature status

| Scope | Evidence and limits |
| --- | --- |
| M1–M2 · Accounts and live score | Local tests covered bearer auth, role checks, extras, wickets, score totals and recovery after restart. |
| M3 · WebSockets | Both final 50-client runs delivered 1,050/1,050 frames including 40 replays. Maximum latency was 345 ms with the atomic writer and 418 ms with the regular writer. One earlier run during a Docker build reached 1,078 ms. Public latency is unverified. |
| M4 · Predictions | Concurrency tests covered duplicate and late submissions. A correct bucket earns 10 points, an adjacent bucket 3, otherwise 0. |
| M5–M6 · Chat and AI | Local tests covered throttling, abuse rejection, fallback and grounded answers. See the [AI usage log](#ai-usage-log) for live provider results. |
| M7 · Mobile and accessibility | Nine browser tests passed on both writer paths, including keyboard focus, narrow screens, error recovery and offline reload. |
| G1–G2 · Scaling and recaps | [Two-gateway recovery](docs/SCALING.md) was tested locally. Recaps contain the final score and two verified highlights. |
| Bonus | Offline scorecards, voice controls and wicket alerts passed browser tests. Physical microphone and push delivery still need device checks. |

The [submission report](docs/SUBMISSION.md) separates local Docker results from public verification. A sleeping host pauses the simulator.

## AI usage log

The 25 December 2026 check used synthetic inputs. These figures cover the three successful Groq requests only. They are not a forecast of daily usage.

| Feature | Provider and model | Observed result | Reported tokens |
| --- | --- | --- | ---: |
| Commentary | Groq · `openai/gpt-oss-20b` | HTTP 200, line passed the delivery validator | 309 |
| Ask the match | Groq · `openai/gpt-oss-20b` | HTTP 200, top scorer routed to `scorer` | 258 |
| Chat moderation | Groq · `openai/gpt-oss-20b` | HTTP 200, synthetic message classified safe | 301 |
| **Successful requests** | **Groq** | **3 validated** | **868** |
| Backup check | Gemini · `gemini-3.1-flash-lite` | HTTP 403. The cooldown skipped the next two cases. Failover passed with mocked responses only. | — |

For a new run, inspect `AI validated` and `AI unavailable` in the service logs. An admin can inspect `GET /api/admin/operations`. A Redis reservation counts an attempt before inference. A validated response confirms usable output. The provider dashboard remains the source for billing.

**Development assistance.** Codex helped audit the application, implement and test the worker, fix Docker startup and keyboard focus, and prepare these documents. Local checks used synthetic fixtures for provider failures and browser device events. Secrets and real fan messages are excluded from this log.

## Required endpoints and tool names

Use `demo` for the match ID. Send JSON bodies with `Content-Type: application/json` and protected requests with `Authorization: Bearer <token>`.

| Endpoint | Request and result |
| --- | --- |
| `GET /api/health` | Returns `{"status":"ok"}`. |
| `POST /api/auth/signup` | Send `{email,password,name}`. Returns `{token,user}` for a new fan. |
| `POST /api/auth/login` | Send `{email,password}`. Returns `{token,user}`. |
| `GET /api/matches` | Read the score, `lastSeq` and prediction window. |
| `GET /api/matches/:id/balls?since=<seq>` | Returns `{"balls":[...]}` in ascending order, excluding the supplied sequence. |
| `/ws?matchId=<id>&since=<seq>` | WebSocket replay followed by live JSON events. Each delivery has `"type":"ball"` and an increasing integer `seq`. |
| `POST /api/matches/:id/predictions` | Send `{innings,over,bucket}` before the first delivery. Valid buckets are `0-5`, `6-10` and `11+`. Requires login. |
| `GET /api/matches/:id/leaderboard` | Read the current standings. |
| `POST /api/matches/:id/chat` | Send `{text}` while signed in. Moderation rejects abuse with 422. The sixth message within ten seconds returns 429. |
| `POST /api/matches/:id/ask` | Send `{question}`. The response includes `answer`, `tool`, `route`, `source`, `cycle` and `asOfSeq`. |
| `POST /api/matches/:id/simulate` | Request a simulation step. The server requires an admin token. |

The [Ask router](apps/api/src/ai/ask.ts) accepts the following [tool names](apps/api/src/ai/provider.ts) exactly. They are internal choices returned in `tool`, not additional HTTP routes.

| Question or outcome | Tool names |
| --- | --- |
| Current score, run rate and chase | `score`, `rate`, `required` |
| Leading batter, leading bowler and individual figures | `scorer`, `bowler`, `player` |
| Recent deliveries, an over and boundary counts | `recent`, `over`, `boundaries` |
| Match result, current partnership and fan standings | `result`, `partnership`, `leaderboard` |
| No supported answer | `unsupported` |

For example, “Who is the top scorer?” maps to `scorer`. “What is the weather at the stadium?” maps to `unsupported`. See the [shared route definitions](packages/shared/src/index.ts) and [full contract](docs/API_CONTRACT.md).

## Architecture

See the [system diagram, data model and trade-offs](ARCHITECTURE.md).

```mermaid
flowchart LR
    UI["React match centre"] -->|HTTP| API["API and WebSocket gateways"]
    API -->|WebSocket events| UI
    SIM["T20 simulator"] -->|One transaction per delivery| PG[("PostgreSQL")]
    API <-->|Snapshots, replay and fan actions| PG
    PG -->|Committed outbox| Relay["Outbox relay"]
    Relay -->|Wake-up signals| Redis[("Redis")]
    Redis -->|Pub/Sub| API
    Worker["BullMQ worker"] <-->|Commentary and recaps| PG
    Worker <-->|Jobs and quotas| Redis
    Worker <-->|Commentary and recaps| Model["Groq / Gemini"]
    API <-->|Background tone selection| Model
```

With the Supabase transaction pooler on port 6543, the [writer](apps/api/src/cricket/atomic.ts) submits a proposed delivery to a [single database function](prisma/migrations/202612250006_delivery/migration.sql). It rejects stale sequences, rechecks the cutoff under lock, and commits before the gateway notifies sockets. The gateway keeps the last 128 local deliveries for fast sending and repairs gaps from PostgreSQL. Set `KB_ATOMIC_DELIVERY=true` to exercise this path on a local database after migrations. The regular local writer remains supported.

The [engine](apps/api/src/cricket/engine.ts) computes the next state. The [store](apps/api/src/cricket/store.ts) locks the match row and commits the ball, score, player statistics, prediction updates and outbox records together. A rollback leaves no delivery for fans to see. The [worker](apps/api/src/ai/jobs.ts) reads committed outcomes independently, so a model timeout never holds the scoring transaction open.

### How a reconnecting fan gets missed balls

Suppose a fan last applied delivery **417**. The match reaches **421** while their train passes through a tunnel.

1. The [feed client](packages/shared/src/feed.ts) reconnects with `/ws?matchId=demo&since=417&sync=1`. Retries use randomized backoff. A fresh page starts with the HTTP snapshot’s `lastSeq`.
2. The [gateway](apps/api/src/websocket/hub.ts) registers the socket and reads the committed head. [Replay](apps/api/src/websocket/replay.ts) fetches **418, 419, 420, 421** in sequence from PostgreSQL, up to 128 deliveries per page.
3. If **422** arrives during replay, the gateway raises the target. The same ordered loop sends it after 421. The browser ignores duplicates and reconnects on a gap. It marks the connection live only when `synced.through` matches its cursor.
4. Redis wakes gateways quickly. A 350 ms database check also catches missed notifications. Commentary arrives separately after validation. HTTP snapshots and history include completed lines.

A slow socket gets its own backpressure handling. Above 256 KiB buffered, the gateway pauses that peer. If the buffer stays high for about two seconds it closes the connection with code 1013 so the fan can resume later.

### How commentary stays true to the score

At **154/6**, chasing **158**, the difference between a dot and a boundary is the story. These are illustrative calls from the commentary templates.

> A precious dot for Rao! 4 needed off 1 ball! 154/6 after 19.5 overs.
>
> Four! Mira finds the rope! That wins it! The chase is over. 158/6 after 20.0 overs.

For each new delivery the worker asks the model to compose one line from verified clauses. It can batch multiple deliveries in one request.

| Feature | Model can choose | Server controls |
| --- | --- | --- |
| Ball commentary | A lead, a delivery call and a score ending | Batter, bowler, outcome, score, target, balls remaining and match result |
| Innings recap | Two distinct highlights | Final score and facts computed from the completed innings |
| Ask the Match | An approved question category | Query parameters, read-only match snapshot, calculations and answer text |

The [validator](apps/api/src/ai/script.ts) checks each line against the exact clauses for its delivery. Missing, invented or mismatched facts fail validation. The model never writes to the scorebook.

The worker retries transient failures on unannotated deliveries up to three times. New deliveries never wait for the model or queue. The pooled simulator targets 2.82 seconds per delivery to allow time for database and network variation within the three-second goal. The model can still choose an awkward tone or misclassify a question. The [question router](apps/api/src/ai/ask.ts) narrows that risk with rules and refuses unsupported requests.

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
