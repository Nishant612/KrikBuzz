# Architecture
Implemented in Phase 0. The pnpm workspace builds packages/shared before apps/api via TypeScript project references. Express serves JSON. Zod rejects invalid startup fields before listening. Pino records a generated request ID, method, route template, duration and status. Request bodies, query strings and headers are excluded.
Health is independent of dependencies. Readiness shares in-flight probes and checks PostgreSQL and Redis. Connections are opened on demand. Shutdown stops HTTP intake and closes clients with a ten-second deadline.
Phase 1 uses PrismaPg, Argon2id, signed Bearer tokens, PostgreSQL user lookups, Redis throttling, Helmet and configured CORS. See ENGINEERING_DECISIONS.md. Planned next. A single simulator will commit deliveries, score updates and outbox records atomically. Redis will distribute events across gateways while PostgreSQL remains the replay source. BullMQ workers will handle AI outside the scoring transaction. React will consume the shared contracts.


## Phase 2 implementation
apps/api/src/cricket separates pure engine.ts, PostgreSQL store.ts and HTTP/scheduler runtime.ts. The API starts the scheduler by default. apps/api/src/simulator.ts allows independent execution. See CRICKET.md for locking and recovery. Redis publication is pending Phase 3.

## Phase 3 implemented
See [WebSocket design](WEBSOCKETS.md). The gateway starts with the API. PostgreSQL provides ordered delivery pages. Redis Pub/Sub accelerates fan-out. The shared browser adapter provides durable delivery checkpoints.

## Phase 4
The predictions module uses the simulator's pg pool and shared authentication service. The simulator updates the window and standings before committing each delivery. The relay delivers bounded leaderboard snapshots. See [prediction concurrency guarantees](PREDICTIONS.md).

## Phase 5
Authenticated chat uses a shared Redis sliding window, an injected moderation provider and a PostgreSQL chat/outbox write. The simulator and live feed never await moderation. See [chat architecture and testing](CHAT.md).

## Phase 6

Run pnpm worker alongside the API. PostgreSQL retains pending work, BullMQ schedules it and the transactional outbox distributes completed results. See [AI](AI.md).

## Phase 7 browser client

The [match centre](MATCH_CENTRE.md) boots from the current HTTP scorecard and passes its sequence to connectFeed. Existing consumers can omit this argument to keep the original IndexedDB checkpoint behavior. HTTP remains authoritative for statistics and recovery. Client routes are /, /scorecard, /insights, /predict, /chat and /ask.

## Phase 8 leadership

The [two-gateway setup](SCALING.md) uses a session advisory lock for one persistent simulator leader and a match row lock for transaction isolation. Each server has its own connections and peers. Committed deliveries flow through a shared outbox and Redis, with PostgreSQL replay as the recovery path. Reserve an extra direct PostgreSQL session per simulator contender.

## Phase 9

[Offline, push and voice architecture](PWA.md) separates public IndexedDB snapshots from the private in-memory session. The service worker caches static assets and handles background notifications. Wicket jobs use PostgreSQL claims in the existing independent worker, so a push provider cannot delay a score transaction. Browser recognition feeds the same editable Ask field used by keyboard users.

## Release topology

Caddy terminates browser traffic and balances HTTP and WebSocket upgrades over two private API instances. Each competes for simulator leadership. The separate worker and both gateways report samples to PostgreSQL. See [configuration and recovery](DEPLOYMENT.md) and [capacity](CAPACITY.md).
