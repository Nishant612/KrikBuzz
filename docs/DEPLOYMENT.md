# Deployment and recovery

Local staging only. No public address has been provisioned. Use Node 24, pnpm 11.25 and Docker Compose v2 with Linux containers. This stack runs independently of development and has its own database and Redis volumes. No provider keys required for local verification.

## Start on a fresh machine

From the repository root, run the generator **once**. Skip it when .env.release exists. It refuses to overwrite credentials. Keep the file private, outside version control and shared backups. Check Windows file ACLs and OneDrive sharing if using a synced desktop.

```powershell
node scripts/release-env.mjs
docker compose --env-file .env.release -f compose.release.yml config -q
docker compose --env-file .env.release -f compose.release.yml build setup edge
docker compose --env-file .env.release -f compose.release.yml up -d --no-build --wait --wait-timeout 180
docker compose --env-file .env.release -f compose.release.yml ps -a
node --env-file=.env.release scripts/release-smoke.mjs
```

Open [the match centre](http://127.0.0.1:8090). Sign in with RELEASE_ADMIN_EMAIL and RELEASE_ADMIN_PASSWORD from the private file to see Operations. Use a separate profile to create a fan. The local smoke test creates a disposable fan per run, checks 401/403 and admin authorization and expects fresh samples from gateway-a, gateway-b and worker-jobs. It also checks deep links, manifest, service worker, health, readiness, two live sockets, reconnect ordering, historical data and commentary. For browser verification after pnpm install --frozen-lockfile and pnpm --filter @krikbuzz/web exec playwright install chromium run

```powershell
node --env-file=.env.release apps/web/tests/release-admin.mjs
```

Stop with `docker compose --env-file .env.release -f compose.release.yml down`. Named volumes persist. Never add -v for upgrades or rollback. Start again with the up command. Avoid running setup concurrently from multiple deployments.

## Trust boundaries and configuration

Caddy serves built assets and routes /api/* and /ws over the private Compose network. Only the edge publishes ports. TRUST_EDGE assumes exactly one trusted proxy. Keep API ports private. There is no TLS on loopback. Setup exits successfully after Prisma migrate deploy, runtime grants and owner-verified admin seeding. A different password or role for an existing administrator stops deployment. Editing the file alone does not reset that account.

- DB_PASS belongs to PostgreSQL initialization and setup. Preserve it across restarts. RUNTIME_PASS is 32 random bytes in hex for krikbuzz_app. Setup refreshes DML grants and excludes migration history. Application processes receive the restricted DSN. Do not share a database cluster with unrelated projects.
- CACHE_PASS protects private Redis with AOF and noeviction. SIGNING_SECRET signs 12-hour JWTs. Rotating it invalidates sessions across gateways. Use distinct values per environment. Never publish Compose config output, container inspections or env files.
- RELEASE_GROQ_ENABLED defaults to false. Chat fails closed and local answers and commentary remain available. Only enable after independently verifying Free access and setting RELEASE_GROQ_KEY on the host. The switch cannot verify billing. See [AI budgets](AI.md). No live requests are required for the tests.
- Leave RELEASE_PUSH_PRIVATE, RELEASE_PUSH_PUBLIC and RELEASE_PUSH_SUBJECT empty or configure all three using a stable VAPID pair and contact as described in [PWA](PWA.md). Device push, real speech and installation need separate device checks.

## Operations

GET /api/health must return exactly `{"status":"ok"}`. GET /api/ready is for routing and returns 503 on dependency failure. Look for setup exit 0 and healthy PostgreSQL, Redis, API, gateway and worker. Check Caddy with the smoke script. The worker probe checks a fresh running sample and Redis. Docker restart policies handle process exits. An unhealthy running process still requires investigation.

In Operations compare persisted and published sequence and backlog over multiple 10-second samples. Stale instances remain visible for up to one day. Counters reset on restart. Investigate gaps, slow disconnects, moderation errors, settlement failures or growing pending commentary. Publish lag measures the latest published ball. Fan-out measures server work, not browser receipt. AI timings and error ratios cover instrumented calls, with moderation reported separately. Use the load report for end-to-end timing. Restrict log access and inspect only relevant services with docker compose logs --tail 50 using the same project flags.

## Upgrade, backup and rollback

1. Save the previous source revision, image tags, secret versions and migration list. Set RELEASE_TAG to a unique build label in the private file. Preserve prior images. Validate migrations against a restored copy first.
2. Before changing schema, back up to a private location. Example for a **POSIX shell** with restrictive umask and binary-safe redirection. Do not place dumps in the repository.

```sh
umask 077
docker compose --env-file .env.release -f compose.release.yml exec -T postgres pg_dump -U krikbuzz -Fc krikbuzz > "$HOME/krikbuzz-backup.dump"
docker compose --env-file .env.release -f compose.release.yml exec -T postgres pg_restore -l < "$HOME/krikbuzz-backup.dump" >/dev/null
```

3. Encrypt and retain protected off-host copies and a consistent queue volume snapshot. Test restore into an empty isolated database with pg_restore --exit-on-error --no-owner --no-acl, then run setup, compare row counts and lastSeq, and smoke test. Do not run two environments against one queue or send duplicate device notifications. A snapshot cannot recover subsequent commits.
4. Build, run up and verify. For an application-only rollback with compatible schema, restore the previous revision and tag, then run up with --no-build --pull never. If incompatible, stop writers and retain the failed state. Prefer a forward repair. Otherwise restore a tested backup in isolation, reconcile later writes, verify sequence continuity and switch traffic only with approval. Never reset migrations on live data.
5. For Redis loss restore the queue and verify subscriber readiness, publication backlog, pending jobs and rate budgets. For a single failed gateway, confirm the remaining instance advances before restarting the failed one. A host outage affects every replica on this machine.

## Future public handoff

Requires explicit publication approval, a verified non-sleeping free VM with adequate CPU, memory, storage, egress and persistent ports plus hostname/DNS control and SSH access. Confirm projected cost is zero including IPv4, backups and bandwidth. Do not assume eligibility or enable paid upgrades. Keep private keys local. Generate new secrets directly on the target. Set SITE_ADDRESS to the bare hostname, PUBLIC_ORIGIN to https:// followed by that hostname, HTTP_BIND to 0.0.0.0:80 and HTTPS_BIND to 0.0.0.0:443. Allow inbound 80/443 and restrict SSH. Verify DNS and persistent Caddy certificate storage. Rebuild and run setup. From a separate network run `node scripts/release-smoke.mjs https://YOUR_HOST` without an env file. This checks HTTPS and WSS without sending admin credentials. Verify TLS renewal, extended uptime, real browser permissions and login separately.

Before publication, address dependency audit findings, reduce build tooling in the backend image, pin reviewed image digests, verify backup restoration and arrange external monitoring. This local exercise does not certify public availability or disaster recovery.
