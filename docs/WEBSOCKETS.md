# Native live feed

## Run locally
Start Docker Desktop. In the repository root run
```powershell
pnpm install --frozen-lockfile
docker compose up -d --wait
pnpm db:migrate
pnpm build
pnpm start
```
The API starts the simulator, gateway, Redis subscriber and outbox dispatcher. Use the existing local DATABASE_URL, DIRECT_URL and REDIS_URL. No new keys are required.

## Manual replay
Open http://localhost:4000/api/health and use the browser developer console. Run the following in two tabs.
```js
let last = (await (await fetch('/api/matches')).json()).matches[0].lastSeq
let socket
function watch() {
  socket = new WebSocket('ws://localhost:4000/ws?matchId=demo&since=' + last)
  socket.onmessage = ({data}) => {
    const event = JSON.parse(data)
    if (event.type !== 'ball') return console.log(event)
    console.assert(event.seq === last + 1, 'Gap or duplicate', last, event.seq)
    last = event.seq
    console.log(last, event.play, event.score, event.wickets)
  }
}
watch()
```
Run socket.close() in one tab. Let the other tab receive four more balls. Run watch() in the first tab. Check that its missed sequences arrive in order before later live balls. A cursor of zero requests the entire history. In production use wss. A direct HTTP GET without a WebSocket upgrade is not a subscription.

## Contract
Public, read-only /ws?matchId=demo&since=0 accepts a nonnegative safe integer cursor, exclusive, default zero. Missing or duplicate match parameters and malformed cursors yield HTTP 400. Unknown matches yield 404. A cursor beyond the authoritative head closes with 1008. Sending application messages also violates the read-only policy. Payloads over 1 KiB are rejected. Retry a 1013 from the last applied sequence.

Ball JSON uses the same outcome as the history API. Only ball uses seq. A match_reset carries matchId, cycle and firstSeq immediately before the new cycle's first ball. A client that opts into sync=1 gets a synced frame with through after initial catch-up. Internal innings_complete jobs stay private.

Auxiliary events use matchId and eventId. Commentary adds ballSeq, source and text. Chat adds name and text. Prediction_open and prediction_locked carry cycle, innings and over. Leaderboard_update includes cycle, innings, over, runs, bucket and top ten. Prediction_locked may carry voided true. Innings_summary includes cycle, innings and three highlights. Error carries code. Type names are lowercase. These live-only notifications are independent of delivery ordering. Consumers should key late commentary by ballSeq and refresh auxiliary state on reconnect. Prediction and leaderboard producers are active. Chat messages include id and createdAt for deduplication and history. See CHAT.md. AI commentary and summaries are pending.

## Recovery design
1. The simulator commits a delivery, its sequence, and the outbox row in one PostgreSQL transaction. Dispatchers claim up to 64 rows using SKIP LOCKED and a five-second lease. Publication occurs after the claim transaction ends. Acknowledgement is conditional on the lease ID. A crash before acknowledgement can cause another publish.
2. Redis Pub/Sub signals a gateway to read the committed head. Channels are scoped by database path and match. The gateway reconciles again on subscription readiness and every 350 ms while fans are present. Redis has no durable cursor. Publisher success with zero subscribers is possible.
3. Register each peer before reading the head. During replay retain the maximum requested sequence, a constant-size substitute for buffering every live payload. Only one asynchronous send loop owns the cursor. Read ascending pages of at most 128 rows and share identical in-flight reads and serialized frames across peers. Each next sequence must equal cursor + 1. Subsequent notifications extend the target while reads are pending. No await separates the last target check and clearing the busy flag.
4. A broken page or unavailable replay source closes the affected connection for retry. A failed periodic head read retries on the next reconciliation. Heartbeats ping every 15 seconds and terminate peers still waiting at the next pass. Above 256 KiB buffered, a peer pauses for up to about two seconds before closing. Other peers continue independently. The gateway currently caps connections at 10,000 per process, an operational guard only.
5. packages/shared/src/feed.ts exports connectFeed(endpoint,matchId,onScore,onStatus,onEvent). It stores the latest score-bearing delivery and cursor together in IndexedDB, serializes application, discards repeats and reconnects with exponential jitter on a gap. Its stop function disables retries. The full offline scorecard and visual connection indicator belong to the web app phases.

## Reproduce the test
Run pnpm check and pnpm test:ws. The harness requires loopback PostgreSQL with CREATE DATABASE rights and local Redis. It migrates and drops only a uniquely named test database. A loopback TCP proxy interrupts only the test's Redis connections. The test runs real native clients and the gateway in one Node process. It explicitly drives the same transactional tick used by the simulator at accelerated cadence and waits for each fan-out before the next tick. This is a correctness and latency test, not a throughput saturation benchmark.

Ten of fifty sockets disconnect for four deliveries. The script verifies every client history, repeats an outbox notification, interrupts both Redis sockets and checks database recovery, resubscription and five fresh notifications. It also checks malformed and future cursors, an expired claim and the browser adapter with Node's WebSocket and an in-memory IndexedDB test double. The adapter probe runs outside the timed sample. Replayed messages count toward completeness only. Latency uses a single monotonic clock from before the scoring transaction to the client's message callback. Percentiles use nearest rank. The report is written to docs/ws-load-50.json. Optional sizes are pnpm test:ws 100 and pnpm test:ws 200.



## Phase 6

commentary carries ballSeq, text and source. innings_summary carries cycle, innings, three highlights and source. Both arrive asynchronously. Reconcile against HTTP history after reconnect as described in [AI](AI.md).

## Gateway restart

A draining server closes sockets with 1012. Reconnect through the balancer using the last contiguous sequence as since. A different process can serve all missed deliveries. See [local scaling and replay tests](SCALING.md).
