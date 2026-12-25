# Authentication decisions
- Strict signup rejects unexpected fields before hashing. The service explicitly sets FAN. PostgreSQL arbitrates duplicates. Seed refuses to upgrade an existing fan or silently rotate an admin password.
- Argon2id uses 19,456 KiB, two iterations and one lane with library-generated salts. Unknown account login performs dummy verification. Benchmark these costs before deployment.
- HS256 JWTs require issuer, audience, subject, issued time, expiration and a valid signature. Each protected request reloads the user by UUID. The database lookup costs one query but immediately reflects role changes and deleted users. Stolen valid tokens remain usable until expiry unless the principal is removed or signing key rotated. No refresh or logout service yet.
- Redis atomically counts 20 combined signup/login attempts per IP in a fixed 60-second window. Fixed windows permit boundary bursts. The limiter returns 503 on Redis failure. Configure trusted proxy addresses before deploying behind a reverse proxy. No forwarded IP header is trusted by default.
- The simulation route persists an authenticated request. Its consumer is deferred to the engine phase. The service checks the current role before accepting a command. Recheck authorization when processing deferred commands.
- The Prisma client is generated inside the API because it is currently the only database consumer. Extract a shared database package when adding the simulator. Runtime Prisma and the lightweight readiness probe currently use separate pools.

## Phase 3
Coalesce live notifications to the largest committed sequence, then fetch from PostgreSQL. This adds a database read but avoids a separate buffer for each live message and handles loss and duplication. See WEBSOCKETS.md for trade-offs. Redis acknowledgement cannot prove client receipt. A future multi-gateway test must evaluate replay query amplification.

## Phase 4
Database row locks arbitrate the first-ball race. A conditional settlement claim prevents duplicate awards, while incrementally updated Standing rows avoid regrouping all predictions on every score. Public events carry only the top ten. See [scoring policy and stale-cycle trade-off](PREDICTIONS.md).

## Phase 5
Use Redis server time and unique sorted-set members for concurrent fan attempts. Limit before provider calls. Use the configured provider at runtime (Groq by default), deny malformed verdicts, and isolate the synthetic provider inside test processes. See CHAT.md for data flow, overload behavior and limits.


## Phase 6

Constrain model output to approved indexes and tool names. Backend code owns every number. This reduces linguistic variety and allows deterministic recovery under limited free quota. See [AI](AI.md).

## Phase 8

A session advisory lock on DIRECT_URL keeps the simulator on one writer across ticks. Running the transaction on the lock-owning session ties leadership to database connectivity. The existing match lock still protects deadline checks, admin commands and score updates. A loopback TCP balancer keeps local reproduction independent of a hosted load balancer. See [the failure tests](SCALING.md).

## Phase 9

The browser retrieves the active public VAPID key from the API so a private signing key never needs to enter the frontend build. Subscription ownership is tied to a fan account and device. A durable PostgreSQL queue derives work from committed wickets outside the simulator, with deduplication at the database, provider topic and service worker. Only public scorecards and balls are persisted for offline access. Voice input requires an explicit submit after transcription. See [device checks and limitations](PWA.md).

## Release design

Use one Compose project for reproducible local deployment and separate runtime grants from setup. Host failure remains a shared risk. [Decision table](INTERVIEW_PREPARATION.md#decision-review) and [failure tests](release/README.md).
