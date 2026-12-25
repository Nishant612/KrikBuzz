# Phase 10 local release results

Local gate verified with Node 24.19.0, pnpm 11.25, Windows, Docker Desktop and Chromium. No public deployment, live inference, external push dispatch or paid infrastructure. Hosted CI and device testing are separate checks. See [release steps](../DEPLOYMENT.md) and the [reviewer walkthrough](../DEMO.md).

## Acceptance evidence

- [Check](check.txt) passed lint, strict type checks, 66 tests across seven files and the web build. [Configuration](check-phase1.txt), [database and Redis](test-infra.txt) and the development HTTP smoke passed. Readiness now waits for the subscriber and infrastructure. The initial one-shot probe raced startup, so the development smoke retries 503 while retaining exact status and body assertions.
- [Auth](test-auth.txt) passed registration races, Argon2id, malformed and expired tokens, role enforcement, real admin and revocation checks. [Cricket](test-cricket.txt) exercised eight writers, extras, rollback, restart and replay.
- [Predictions](test-predictions.txt) accepted one of 32 duplicate submissions, accepted all 60 distinct submissions and rejected eight queued late entries. Repeated settlement 24 times. [Chat](test-chat.txt) accepted five and limited nine of 14 concurrent requests across two processes.
- [AI](test-ai.txt) and [push](test-push.txt) verified failure paths with controlled providers. [Playwright](test-web.txt) passed nine tests including accessibility, mobile, offline recovery, voice controls and push interactions.
- [First deployment](first-boot.txt) observed sequences 10–15. [Redeployment](staging.txt) observed 88–93 on the same volumes. A clean Linux build required excluding host node_modules and dist. Both images built. Setup migrated and seeded, then verified the existing administrator on restart. The restricted application role cannot create databases or roles, has no superuser flag and cannot update migration history. [Chromium](admin-ui.txt) verified all three process names after admin login.
- [Isolated restore](restore.txt) used pg_dump -Fc into a network-disabled disposable PostgreSQL 17 container. Initial restore tried granting privileges to a missing role. Using --no-owner --no-acl restored all seven migrations and 102 balls, matching the saved cursor. Setup must reapply grants before serving. This verifies the database snapshot only.
- BullMQ 6.9.1 includes cron-parser 5.10.7. The production audit returned no known vulnerabilities and the queue retry and restart checks passed.

## Load and recovery

All timings in ms. Counts include replay. Live percentiles exclude replay. Each link contains the raw machine-readable run, time, client count and failure checks.

|Gateways|Clients|Verified deliveries|Replayed|Median|p95|p99|Max|Takeover|
|---:|---:|---:|---:|---:|---:|---:|---:|---:|
|1|[50](ws-load-50.json)|1,050|40|104.07|185.13|310.52|310.87|—|
|1|[100](ws-load-100.json)|2,100|80|104.81|192.72|247.10|248.28|—|
|1|[200](ws-load-200.json)|4,200|160|113.23|243.46|288.81|291.67|—|
|2|[50](scale-50.json)|1,650|100|99|313|353|354|493|
|2|[100](scale-100.json)|3,400|200|106|302|413|416|448|
|2|[200](scale-200.json)|6,800|400|126|356|412|414|369|

No missing, duplicate or out-of-order balls across these six runs. Every reported live maximum was below one second. The p95 stretch target of 200 ms was met only in the 50 and 100 single-gateway runs. One gateway measures from before the transaction to the local message callback. Two gateways measure from PostgreSQL transaction timestamp to client receipt, using synchronized local clocks. Each two-process test verifies writer ownership in SQL, Redis interruption and recovery, leader termination, survivor replay and graceful close. These loopback tests bypass Caddy and TLS. Only the separate release smoke goes through Caddy.

**Contention matters.** The [first series](contended/) overlapped image builds and other checks. Two-gateway 50 timed out synchronizing a client. The 100 and 200 runs hit 1,208 and 1,873 ms. Single-gateway 200 received all 4,200 frames but reached 1,186.78 ms. Rerunning serially after the competing build without weakening the assertions yielded the table above. Reserve headroom and benchmark the actual host before making latency commitments.

## Reproduction

Use the development .env on loopback with a PostgreSQL role allowed to create temporary databases. Never target release data. Follow the root README for installation, migrations, seeding and Playwright browser setup. The following PowerShell checks overwrite the corresponding release JSON on success. Stop on any nonzero exit.

```powershell
$env:GROQ_FREE_ENABLED = 'false'
$env:RELEASE_RUN = 'true'
foreach ($check in 'check','check:phase1','test:infra','test:auth','test:cricket','test:predictions','test:chat','test:push','test:ai','test:web') {
  pnpm $check
  if ($LASTEXITCODE) { throw $check }
}
node scripts/smoke.mjs
if ($LASTEXITCODE) { throw 'HTTP smoke failed' }
foreach ($n in 50,100,200) {
  pnpm test:ws $n
  if ($LASTEXITCODE) { throw 'Single gateway failed' }
  pnpm test:scale $n
  if ($LASTEXITCODE) { throw 'Two gateways failed' }
}
```

See [single gateway](../WEBSOCKETS.md), [two gateways](../SCALING.md) and [100,000-fan estimates](../CAPACITY.md).
