# Krikbuzz Live architecture

[Setup and test logins](README.md#quick-start) · [Data model](#data-model) · [Trade-offs](#trade-offs) · [Contract](#required-endpoints-and-tool-names)

The scoreboard has one authority. PostgreSQL assigns a durable position to each committed delivery. A fan can see the score before the commentary is ready, and a reconnecting client can recover from the last sequence it actually applied.

## System diagram

```mermaid
flowchart LR
    Fan["React mobile web app"] -->|HTTP and bearer token| API["Express API"]
    Fan -->|Reconnect with since| Hub["Native WebSocket gateway"]
    Hub -->|Replay then live events| Fan
    Fan <-->|Offline scorecard| Cache[("IndexedDB")]
    API <-->|Auth, predictions, chat and Ask| DB[("PostgreSQL")]
    Sim["T20 simulator"] -->|Score and outbox transaction| DB
    Sim -->|After atomic commit| Hub
    DB -->|Committed outbox| Relay["Outbox relay"]
    Relay -->|Publish| Redis[("Redis")]
    Redis -->|Wake gateways| Hub
    Hub -->|Read missing sequences| DB
    API <-->|Rate limits and quotas| Redis
    API <-->|Moderation and intent| LLM["Groq / Gemini"]
    Worker["BullMQ worker"] <-->|Jobs and quotas| Redis
    Worker <-->|Pending balls, recaps and push jobs| DB
    Worker <-->|Commentary and highlights| LLM
    Worker -->|Wicket notification| Push["Web Push"]
    Push --> Fan
```

The [hosted entry point](apps/api/src/hosted.ts) starts the API and worker in one Node process. Express serves the production web build on the same origin as the socket. Local development can run the web app, API and worker separately. The Compose deployment also supports multiple gateways behind Caddy.

## Following one delivery

1. **Score.** The [engine](apps/api/src/cricket/engine.ts) advances the match. Wides and no-balls change the score without advancing the legal-ball counter. The first delivery locks predictions even when it is an extra.
2. **Commit.** The writer checks the sequence and due time under a match lock. It saves the ball, state, player figures, any prediction settlement and outbox entries in one transaction. A rollback exposes no new score.
3. **Publish.** The [atomic writer](apps/api/src/cricket/atomic.ts) hands a committed event to its local gateway. The outbox relay publishes through Redis so other gateways can catch up. A 350 ms reconciliation check covers missed wake-ups.
4. **Enrich.** The [worker](apps/api/src/ai/jobs.ts) reads pending deliveries in batches of up to 12. It validates one line per ball, then saves each line and its commentary event together. The browser updates the corresponding delivery by `ballSeq`. Failure leaves the score intact.

## Data model

The [Prisma schema](prisma/schema.prisma) defines the records. [SQL migrations](prisma/migrations) also define database functions and constraints. The same match ID, `demo`, survives every restart and repeated game. A cycle identifies a particular game. The delivery sequence continues across cycles.

| Records | Identity and purpose |
| --- | --- |
| `User`, `Membership`, `SimulationRequest` | Account identity and role, membership state and administrator commands. The API checks the stored role before privileged actions. |
| `Team`, `Player` | A roster slot is unique within a team. A delivery refers to the batter and bowler in the match roster. |
| `Match`, `MatchCycle` | The match stores its current checkpoint and `lastSeq`. A cycle is keyed by `(matchId, number)`. |
| `Innings`, `Over` | An innings belongs to a cycle. An over is keyed by `(matchId, cycle, innings, number)`. |
| `Ball` | The key `(matchId, seq)` provides replay order. Outcome and cumulative figures are committed first. Commentary and its source can arrive later. |
| `BattingStats`, `BowlingStats` | Per-player totals keyed by match, cycle, innings and player. |
| `Prediction`, `Standing` | The key `(matchId, cycle, innings, over, userId)` prevents a second prediction. Standings aggregate points per user and cycle. |
| `ChatMessage`, `InningsSummary` | Approved messages belong to a match. One summary per match, cycle and innings stores three highlights. |
| `OutboxEvent`, `OperationalSample` | Durable publication work and process health snapshots. Expiring claims allow another relay to retry after interruption. |
| `PushSubscription`, `PushJob` | A subscription identifies a browser endpoint. The job key `(endpoint, matchId, seq)` deduplicates a wicket alert. |

## Reconnect and replay

A fan disconnects after sequence 417 and reconnects with `/ws?matchId=demo&since=417` when the match is at 421. The [gateway](apps/api/src/websocket/hub.ts) registers the peer before reading the committed head. The [replay loop](apps/api/src/websocket/replay.ts) sends 418 through 421 in order. If 422 commits during replay, it raises the target and follows 421. The cursor advances only through contiguous deliveries.

The gateway shares in-flight page reads, reads up to 128 deliveries per page and bounds the send buffer for each fan. A stalled peer can disconnect and resume. Completed commentary is available through HTTP history even if the client missed its separate event.

## AI boundaries

- **Commentary.** The model composes a line from verified clauses. The [validator](apps/api/src/ai/script.ts) checks wording, order and score against each delivery. Invalid output can trigger a retry or a labelled fallback.
- **Ask.** The model classifies the question. Only approved tools run. Server code reads a consistent PostgreSQL snapshot and supplies the numbers. The response includes the sequence used. Unsupported questions receive a refusal.
- **Chat.** The API enforces five messages per ten seconds per user. A provider must approve new text and local checks can veto approval. If no verdict is available, the message stays unpublished.
- **Availability.** Redis enforces shared provider budgets. Groq passed live verification. Gemini returned HTTP 403 during the recorded check. See the [usage log](README.md#ai-usage-log).

## Trade-offs

| Decision | Benefit | Cost and mitigation |
| --- | --- | --- |
| PostgreSQL transaction and outbox | Scoring and settlement survive restarts together. | Match writes serialize. Keep inference outside the lock and monitor transaction duration. |
| Redis notifications plus durable replay | A lost notification does not lose a delivery. | Reconnect bursts increase database reads. Share pages, cache recent frames and spread retries. |
| Asynchronous, constrained commentary | A slow model cannot stall the score or invent statistics. | Fans may briefly see pending commentary. Constrained phrasing reduces variety and fallback is labelled. |
| Moderation fails closed | Unreviewed messages cannot reach other fans. | Provider outages can temporarily disable posting. Continue serving the score and approved history. |
| Combined hosted process | One deployment serves the site, API, sockets and worker. | CPU and memory are shared. A sleeping host pauses simulation. Use always-on hosting for uninterrupted play and separate workers as demand grows. |

### What breaks first at 100,000 fans?

One gateway caps connections at 10,000. Ten full gateways would have no spare capacity for reconnects or failure. Provision headroom, distribute upgrades and measure send queues, event-loop lag and database waits. At 1 KB per frame, a single delivery sends about 100 MB before protocol overhead. A reconnect surge adds replay reads and TLS handshakes. The [capacity model](docs/CAPACITY.md) explains these estimates. The [local tests](docs/SUBMISSION.md) do not establish public performance at that scale.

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
