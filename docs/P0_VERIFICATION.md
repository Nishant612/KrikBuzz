# P0 verification · Krikbuzz Live

## What changed

- The transaction pooler path uses a dedicated connection, the existing TypeScript cricket engine and a single PostgreSQL function. The function checks the sequence, row lock and scheduled time before writing. It commits scores, player stats, prediction settlement and outbox rows together. Regular PostgreSQL installations can opt in with `KB_ATOMIC_DELIVERY=true` after applying migrations.
- The writer gateway hands committed deliveries to the existing ordered replay loop. It retains 128 recent frames and still queries durable history for absent frames. Redis remains a wake-up signal for other gateways.
- The previous per-message daily limit of 20 became a shared budget. At most 80 new chat moderation calls are possible per day, subject to the 85-call combined limit and six calls per minute. A repeat of an approved message can reuse that approval for six hours on the same gateway. User rate limits and local checks still apply. New messages fail closed when moderation is unavailable.
- One validated Groq style guide can cover six hours of commentary. The guide contains two choices for each of 19 situations. Each line uses the current delivery's verified data. The AI label means model-directed style selection. No generated score, user message or previous match narrative is reused.

## Mandatory checks

The final lint, TypeScript and production build checks passed with 76 unit tests across nine files. A longer cloud sample from sequence 1675 through 1775 contained 100 consecutive intervals averaging 1.557 s with a maximum of 1.635 s. All 101 deliveries had AI-directed commentary, with no pending or fallback entries at inspection.

| Area | Result |
| --- | --- |
| M1 Auth | Signup, duplicate email, invalid credentials, JWT validation, cookies, logout, owner-only role changes and revocation passed. |
| M2 Scoring | Eight competing writers, intentional outbox rollback, 220-ball game, restart, free-hit state, player totals and replay passed. |
| M3 Realtime | Local test delivered 1,050/1,050 frames including 40 replayed, maximum 614.18 ms. Two local gateways verified 3,300 deliveries at 100 clients with zero sequence errors, including recovery and failover. |
| M4 Predictions | One winner among 32 duplicate submissions, all 60 distinct entries accepted, eight late entries rejected. Repeated settlement 24 times with no double points. |
| M5 Chat | Fourteen concurrent sends from one account yielded five approvals and nine throttles. Two identical live moderation tests returned 201 with one provider call. Both test writes rolled back. Isolated Redis test verified the new daily and minute ceilings. |
| M6 AI | Validated a live Groq plan and reused it. Controlled-provider tests verified timing, fallback, three attempts, unsupported questions, restart recovery and idempotent recaps. |
| M7 UI | Nine browser tests passed, covering desktop and mobile flows, signup, chat, predictions, Ask, offline recovery, voice controls and push behavior with test providers. |

## Cloud-backed replay and latency

The [recorded sample](p0-live.json) used a local Node API and Vite proxy with Supabase and Upstash. Each of 50 sockets requested four missed deliveries, synchronized and received 20 common live balls. All 1,000 live frames arrived in order. Estimated p95 was 140 ms and maximum 162 ms. The longest of the 19 intervals was 1,576 ms. A previous intermediate build had a 3,294 ms gap, which prompted the dedicated writer and extra scheduling margin.

The [read-only measurement](../apps/api/test/cloud-readonly.mjs) compares PostgreSQL transaction timestamps with receipt times. It estimates clock offset using the fastest clock probe, with a 185 ms round trip here. Its assertion adds half the round trip to the slowest latency. These are finite samples, not a guarantee against network disruption. The measurement includes database work and excludes browser rendering. Replay checks ordering separately from live latency.

With the API, worker and web app already running and the simulation past sequence 4, run `node --env-file=.env apps/api/test/cloud-readonly.mjs`. Append `--report` only to replace the JSON report. The remaining integration tests require an isolated local database and Redis. Never point load tests that create temporary databases at production.

## Free-tier operation

No plan changes, paid fallback or new paid providers. The existing free-only setting must match the provider account. These limits govern this application's requests, not other consumers of the key. Provider limits and storage, bandwidth and Redis command quotas still apply. Continuous simulation grows the database. Stop development processes when idle and monitor provider usage. Do not assume a free plan supports continuous operation indefinitely.
