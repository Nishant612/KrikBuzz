# Two-gateway demonstration

## Reproduce the automated run

Use Node 24, pnpm and Docker Desktop. Follow the root setup guide for a local .env. DIRECT_URL and REDIS_URL must point to 127.0.0.1. Use a PostgreSQL development account that can create databases. No AI keys are needed.

```powershell
pnpm install --frozen-lockfile
docker compose up -d --wait
pnpm check
pnpm test:scale 50
pnpm test:scale 100
pnpm test:scale 200
```

Each run starts two separate compiled API processes with simulation enabled on ephemeral ports. Both use the same temporary migrated database and the same local Redis instance. The harness starts a loopback balancer, opens native WebSockets, disables inference and injects faults on the test connections. It drops only its own temporary database after closing clients and processes. The normal worker is unnecessary for this delivery benchmark. A successful run replaces the corresponding scale JSON under docs. CI runs the 50-client case.

## Interactive demo

After local migration and seeding, run each line in a **separate** PowerShell terminal at the repository root. Use the same .env for every process. Stop any previous demo API or simulator first so only these two processes compete. The worker runs independently with deterministic fallback. Keep the admin and AI secrets in the root .env.

```powershell
$env:PORT='4000'; $env:SIMULATOR_ENABLED='true'; $env:GROQ_FREE_ENABLED='false'; pnpm start
$env:PORT='4001'; $env:SIMULATOR_ENABLED='true'; $env:GROQ_FREE_ENABLED='false'; pnpm start
pnpm balance
$env:GROQ_FREE_ENABLED='false'; pnpm worker
$env:KB_PROXY_PORT='4100'; pnpm web
```

Open [the match centre](http://localhost:5173) in two tabs. Check [gateway A](http://127.0.0.1:4000/api/ready), [gateway B](http://127.0.0.1:4001/api/ready) and [the balanced API](http://127.0.0.1:4100/api/matches). Watch for one “Simulator elected” log and subsequent “Committed delivery” lines. Press Ctrl+C in the elected process and check that the survivor continues from the next sequence. Restart the stopped terminal to restore capacity. Stop each process with Ctrl+C when finished.

For a direct comparison use the browser console on the local match page. Start both clients at the same recent cursor. Compare the sequence and cumulative score from the two ports.

```js
const {matches} = await (await fetch('/api/matches')).json()
const since = Math.max(0, matches[0].lastSeq - 3)
const feeds = [4000,4001].map(port => {
  const ws = new WebSocket('ws://127.0.0.1:' + port + '/ws?matchId=demo&since=' + since)
  ws.onmessage = ({data}) => {
    const e = JSON.parse(data)
    if (e.type === 'ball') console.log(port, e.seq, e.score, e.wickets)
  }
  return ws
})
// When finished, run feeds.forEach(ws => ws.close())
```

## Coordination and failure behavior

- Each simulator reserves one direct PostgreSQL session. DIRECT_URL must reach the same database as DATABASE_URL and preserve session affinity. A transaction pooler is unsuitable for DIRECT_URL. Only the holder of the two-integer advisory lock (126263, 1) may tick the demo. It checks the scheduled time and writes through that exact session. Standbys poll every 250 ms. The existing match row lock, sequence constraints and transactional outbox remain in place. A lost session cannot hand its authority to a replacement connection. The server-side idle timeout is 15 seconds for a stalled session. A network partition may take longer to recover than the tested process crash.
- Both relays claim committed outbox rows using expiring leases and SKIP LOCKED. Redis Pub/Sub wakes every gateway. Each reads ordered PostgreSQL delivery history and serves only its own sockets. A high-water cursor suppresses duplicate notifications. A 350 ms reconciliation timer and subscription recovery also trigger catch-up. Auxiliary events have bounded ID deduplication. Pub/Sub has no durable side-event replay, so clients refresh chat, standings, commentary and summaries via HTTP. Both gateways use the same Redis chat limiter.
- The demo TCP balancer routes new connections round robin after checking /api/ready. Existing connections stay pinned. A gateway needs a working database, Redis probe, publisher and subscriber. On shared Redis failure both endpoints become unavailable for new balanced connections while established streams continue through SQL. On shutdown upgrades stop and peers receive 1012 with a 1.5 second grace period. The browser retries with its last sequence. In-flight HTTP requests have a bounded shutdown window.
- This loopback balancer is for demonstration. It has no TLS termination or client IP forwarding, so IP-based limits share the proxy address. Deployment needs a trusted production ingress. The local runs do not measure multi-host latency or database failover.

## How to read the measurements

The test holds the initial match until both contenders and all clients are ready. The requested simulator interval is 500 ms. A temporary PostgreSQL trigger rejects an insert unless that backend owns the lock, and records the writer PID and transaction start. The harness checks a single writer before the crash and a different writer afterwards. Every client payload is compared with the committed Ball outcome in sequence order.

The test cuts both gateways’ Redis connections through a private bridge. Four deliveries must reach all fans while their outbox rows are still unpublished. It then checks readiness recovery, publication of those rows and a fresh common side event after restoration. It kills the leader, waits four deliveries on the surviving gateway and reconnects the dropped half through the balancer. Each synced boundary must equal the last applied sequence. Finally, the survivor drains every connection with close code 1012.

Latency is measured from PostgreSQL transaction start to the test client receiving the frame using local wall clocks. This includes database work. The live column covers the common two-gateway window, including Redis loss. Survivor latency is recorded separately. Replay is excluded from latency and included in payload verification. Takeover measures from kill request to the first new writer transaction, including time waiting for the scheduled tick.

## Local Phase 8 results

Windows, Node 24.19.0, December 24, 2026. Each row covers 33 deliveries with one writer for sequences 1–25 and its replacement for 26–33. Times are milliseconds.

|Clients and report|Initial split|Verified frames|Live p95|Live max|Takeover|Reconnected|Replayed|
|---|---|---:|---:|---:|---:|---:|---:|
|[50](scale-50.json)|25 + 25|1,650|370|396|556|25|100|
|[100](scale-100.json)|50 + 50|3,300|357|390|539|50|200|
|[200](scale-200.json)|100 + 100|6,600|393|486|440|100|400|

All 11,550 expected frames matched PostgreSQL with zero missing, duplicate or out-of-order deliveries. Every run verified four unpublished ball rows during the Redis cut, subsequent outbox recovery, new shared Pub/Sub events, readiness 200 → 503 → 200 on both gateways and close code 1012 for all clients on final shutdown.
