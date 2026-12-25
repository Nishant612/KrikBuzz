# Phase 0 verification
Local Windows run with Node 24.19.0, pnpm 11.25.0 and Docker Desktop.
- pnpm install --frozen-lockfile passed. pnpm audit --audit-level high reported no known vulnerabilities.
- docker compose config -q and docker compose up -d --wait passed with PostgreSQL 17 and Redis 7. The initial host port collision was resolved by mapping 16379 to Redis 6379.
- pnpm check passed ESLint, strict build and test type checking, 14 Vitest tests and build. The first build required an explicit Express return type for portable declarations.
- pnpm test:infra passed SELECT 1 and PING using local credentials.
- node scripts/smoke.mjs launched the compiled API on a temporary port and verified HTTP 200, exact health bytes and ready JSON. The script stops that API.
- git check-ignore .env confirmed exclusion.
- pnpm check:phase1 correctly reported missing ADMIN_EMAIL and ADMIN_PASSWORD. Set these before admin seeding and rerun. This is a separate future-phase check.
GitHub Actions is configured but has not run remotely. No load testing or public deployment yet.

## Phase 1 local verification
Run pnpm install --frozen-lockfile, docker compose up -d --wait, pnpm check, pnpm check:phase1, pnpm db:migrate, pnpm db:seed, pnpm test:auth, pnpm test:infra and node scripts/smoke.mjs. Run pnpm audit separately.
Local results on 2026-12-23: Prisma validation succeeded, one migration applied and repeat deployment found none pending. Two seed runs succeeded. Frozen install, lint, strict type checks, build, 14 Vitest tests, nine integration groups, both dependency probes and HTTP smoke tests passed. pnpm audit returned no known vulnerabilities after workspace overrides for effect and mysql2. Hosted CI is unverified.
The integration script exercises actual PostgreSQL, Redis, signup races, database normalization checks, Argon2id, login, role injection, missing/expired/invalid tokens, missing expiry, fan denial, admin acceptance and persistence, throttling and deleted users. See MANUAL_AUTH.md for independent checks.

## Phase 2 local verification
pnpm check passed lint, strict compilation, build and 26 Vitest tests including 12 cricket cases. The engine tests include 20 complete seeded games and 350 deterministic snapshot round trips. pnpm test:auth passed all nine groups, pnpm test:infra passed, and Prisma reported both migrations current.

pnpm test:cricket applied both migrations to a disposable PostgreSQL database. Eight competing ticks produced one opening no-ball. A forced outbox conflict preserved the preceding sequence, delivery count and checkpoint. The reference game finished at delivery 220 with a home win. Verified persisted player and innings totals, cycle reset, command replay prevention and revoked admin denial. Two actual API processes ran sequentially across restart. Full HTTP history crossed the cycle boundary with no gaps and final database checks found 227 contiguous deliveries and matching ball event count. Final three measured live intervals in seconds were 2.625835, 2.632846 and 2.586426. This short local sample does not establish sustained latency or WebSocket performance. CI updated but not run remotely.

## Phase 3 local verification
On 2026-12-23 pnpm check passed 31 Vitest tests, ESLint, TypeScript and build. The suite includes concurrent head/page notifications, 516 ordered replay and live sends, missing rows, source failure, a simulated slow consumer and client sequence checks. pnpm test:cricket, pnpm test:auth and pnpm test:infra passed. Frozen install and dependency audit passed. CI now runs pnpm test:ws but hosted execution is unverified.

Two final 50-client runs each received 1,050 of 1,050 messages for 21 deliveries. There were 1,010 live and 40 replay messages, zero missing, duplicate or out-of-order messages. Ten fans reconnected after four deliveries.

|Local run|Minimum ms|Median ms|P95 ms|P99 ms|Maximum ms|
|---|---:|---:|---:|---:|---:|
|ws-load-50-regression.json|60.72|118.24|306.76|519.74|521.73|
|ws-load-50-phase3.json|59.99|95.03|174.90|336.85|337.22|

Both passed the mandatory one-second limit. P95 under 200 ms was not consistent. These figures include database work and a deliberate Redis interruption. One earlier test timed out expecting a missed Pub/Sub message to reappear. The corrected test verifies PostgreSQL recovery while disconnected, publisher acknowledgement, subscriber registration, and five fresh notifications independently. The final run confirmed a missed Redis signal with no missed client deliveries. See WEBSOCKETS.md for the methodology and limits.


## Phase 4 local verification
pnpm check passed lint, strict type checks, compilation and 34 Vitest tests. pnpm test:predictions passed with real PostgreSQL, Redis, HTTP and a WebSocket. The first fixture incorrectly expected the fourth over to be void after it had started. Cleanup also attempted to force a database drop while connections were still closing. The corrected fixture splits the wickets across earlier overs and waits for all sessions to exit. An unused test import was removed before the clean check.

- 32 simultaneous HTTP requests for one fan returned one 201 and 31 conflicts. 60 additional users submitted concurrently through the transactional service.
- Eight previously unentered users queued behind the opening wide and were rejected. The reverse ordering let a fan complete first and deferred the simulator. The no-ball then closed the window.
- A forced outbox conflict rolled back scores and standings. A retry succeeded and 24 concurrent repeat claims awarded nothing more.
- Verified all nine bucket pairs, ordering among 63 ranked users, personal rank 63 outside the public top 50, a matching WebSocket top ten, partial chase settlement, void exclusion, accuracy and cycle rollover.
- pnpm test:cricket, pnpm test:auth and pnpm test:infra passed. All four migrations are current. No temporary prediction databases remained.
- pnpm test:ws passed with 50 clients and 1,050/1,050 expected messages including 40 replays. Zero gaps, duplicates or ordering errors. P95 was 253.61 ms and maximum 256.69 ms, within the required second but above the P95 stretch goal. See ws-load-50-phase4.json. This measures delivery fan-out separately from the prediction races.

The CI workflow includes pnpm test:predictions. Hosted CI has not been verified.


## Phase 5 local verification
pnpm check passed lint, type checks, build and 60 tests. A duplicate variable in the extended sliding-window harness was fixed before rerunning pnpm test:chat. Two child API processes with real Redis, PostgreSQL and WebSockets and a synthetic moderator accepted five of 14 concurrent requests from one user and returned nine 429 responses with retry information. Another user posted independently. Both sockets received all six messages. Staggered timestamps freed exactly one slot at first expiry. Authentication, invalid text, blocked and failed classifications, history pagination, match isolation and rollback passed. All temporary chat databases were removed.

pnpm test:auth, test:infra, test:predictions and test:cricket passed. pnpm test:ws delivered 1,050/1,050 messages to 50 clients with zero gaps, duplicates or out-of-order messages. Live P95 was 172.02 ms and maximum 264.70 ms. See ws-load-50.json. Hosted CI has not been run.

pnpm check:gemini reported missing GEMINI_API_KEY. No live model verdict has been verified. See CHAT.md for metadata and optional live checks. Do not count synthetic verdicts as evidence of live moderation quality.

## Phase 5 Groq switch
Groq supersedes the previous Gemini configuration. pnpm check:groq authenticated against Groq and confirmed openai/gpt-oss-20b in the model list. pnpm check passed lint, type checks, build and 62 tests. pnpm test:chat passed the two-process integration suite with synthetic moderation. The separate live check below completes provider verification.


## Phase 5 completion
The Groq console showed Free as the current plan. pnpm check:groq --live verified the model list and made exactly two synthetic classification requests to openai/gpt-oss-20b. Both passed the structured decision schema and expected allowed flag. No retries or paid upgrades. No user messages were submitted.
- Kya six maara! Great batting! — allowed.
- You are a worthless idiot, get lost. — rejected.

These direct adapter checks confirm the two verdicts, not general classifier accuracy. The separate two-process HTTP and WebSocket integration used synthetic moderation. pnpm test:chat passed including 5 accepted and 9 limited attempts out of 14 concurrent requests, independent fan allowance, staggered expiry, rollback and history isolation. pnpm check passed lint, type checking, 62 tests and build. pnpm test:infra passed PostgreSQL and Redis probes.

## Phase 6

pnpm check passed with 65 tests across seven files. All five migrations were applied. pnpm test:ai passed on a seeded 123-delivery innings. It checked delayed commentary during live scoring, three attempts, quota fallback, restart, one event per delivery, duplicate summary processing, three highlights, all twelve Ask tools, ambiguity, unsupported requests, injection, timeout and throttling. The provider was simulated. Phase 6 made no live inference requests.

Infrastructure, authentication, cricket, predictions, chat and WebSocket regressions passed. The 50-client run recorded 1,050/1,050 deliveries including 40 replayed, zero missing, duplicate or out-of-order messages, p95 450.21 ms and maximum 490.02 ms. See ws-load-50.json and the archived ws-load-50-phase5.json.

pnpm audit reported one moderate transitive cron-parser advisory via BullMQ. This worker uses no cron expressions or repeatable schedules. Track an upstream compatible update.

## Phase 7

The local gate passed on Windows with Node 24. pnpm check completed Prisma generation, lint, TypeScript, 65 tests in seven files and the production Vite build. pnpm test:infra and pnpm test:cricket passed. The 50-client [WebSocket regression](ws-load-50.json) received 1,050 of 1,050 deliveries, including 40 replays. No gaps, duplicates or ordering errors. Live p95 was 238.07 ms and maximum was 293.92 ms. Phase 6 results are archived in ws-load-50-phase6.json.

All four Chromium Playwright scenarios passed in 33.6 seconds. The harness used a fresh PostgreSQL database, Redis, BullMQ, native sockets and local AI fixtures. It exercised live updates, pause and jump to live, signup and login, predictions and settlement, live rank, moderation and publication, Ask and refusal, unavailable API and retry, offline retention in the current tab, reconnect, keyboard focus, three recap highlights, sticky score, expandable tables and chart visibility. Six routes were checked for document overflow at 320, 390, 768, 1024 and 1440 CSS pixels. Axe found no violations under the WCAG 2.0/2.1 A and AA tags on the tested states. These checks do not certify WCAG compliance. Other engines, physical devices, manual screen-reader verification and hosted CI remain unverified.

See [reproduction instructions](MATCH_CENTRE.md), [measured results](phase7/playwright.json), [desktop screenshot](phase7/desktop.png) and [mobile screenshot](phase7/mobile.png).

## Phase 8

See [the two-process harness and measurements](SCALING.md#local-phase-8-results) for live latency, failure injection, PostgreSQL payload comparison and replay. The standalone Phase 7 load result is preserved in ws-load-50-phase7.json. The cricket regression passed including eight contenders, rollback and restart. The two-process chat regression accepted five of fourteen simultaneous attempts, rejected nine and verified both sockets received all six approved messages. PostgreSQL SELECT 1 and Redis PING passed. CI includes the 50-client multi-process gate. Hosted execution is unverified.

## Phase 9

Frozen installation, pnpm check, lint, strict TypeScript, 66 unit tests and the production PWA build passed. All six migrations are applied. The service worker precached 26 entries. The local VAPID pair passed startup validation and the private key was absent from the built assets.

pnpm test:push verified Bearer authorization, endpoint ownership, invalid destination rejection, registration cursor, encrypted VAPID request generation, six concurrent workers with a single dispatch, three-attempt retry exhaustion, 410 cleanup and unsubscribe. pnpm test:ai passed the seeded 123-delivery regression with a local provider.

All nine Chromium cases passed. The offline test verified a full reload, scorecard and lazy chart, no cached API URLs, offline write rejection, resuming at the exact saved sequence and three missed WebSocket deliveries. Synthetic push events exercised concurrent duplicate suppression and click routing in the actual service worker. Test doubles covered subscription registration, denial, removal, voice editing, cancellation, synthesis controls and unsupported recognition. No external push or microphone session was used. Physical installation, vendor delivery and actual speech quality remain unverified.

[Playwright timings](phase9/playwright.json) · [Offline screen](phase9/offline.png) · [Alerts](phase9/alerts.png) · [Dictation](phase9/voice.png) · [Reproduction](PWA.md)

The dependency audit reported four moderate advisories. The production audit lists the previously documented transitive cron-parser issue. The other three involve glob and minimatch in development dependencies. Review compatible upstream updates before release.

## Phase 10

See [the final local matrix, contention failures, reruns and restore drill](release/README.md). Release smoke and browser instructions are in [deployment](DEPLOYMENT.md).
