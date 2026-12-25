# Interview preparation

## 60-second introduction

Krikbuzz is a live cricket match centre. Fans watch deliveries, predict the next over and ask about statistics. The hardest requirement is continuity when a connection disappears. PostgreSQL records the score, delivery sequence and work to publish in one transaction. Redis helps both gateways notice commits quickly. A fan can return through either gateway with a cursor and recover the missing history. The same ordering discipline governs predictions. The simulator and a submission agree on which over is still open even when two requests arrive together. AI is deliberately outside the scoring transaction. If inference fails, fans still see deliveries and grounded fallback commentary, while unmoderated chat stays out of the feed. The local failure tests exercise Redis interruptions and simulator takeover. Internet performance and large-scale capacity require separate verification.

## Three-minute walkthrough

- **0–45 seconds** Open two windows and show the score and network frames. Trace React through the edge to Express and the native socket upgrade. Find the match, current innings, overs and balls in [the schema guide](DATABASE_DESIGN.md). A user owns predictions. The outbox records publication work. Operational samples describe processes independently of the score.
- **45–90 seconds** Disconnect one window. Show the last contiguous sequence, wait for two balls and reconnect. Compare replay with HTTP history. Explain the lost-event interval between a naive history query and subscribing. The gateway derives the next page from durable history even for live traffic.
- **90–135 seconds** Follow a prediction through authentication, shared row locks, uniqueness and settlement. Compare a duplicate with a late request. Show the leaderboard and explain why retrying a completed settlement cannot award points twice.
- **135–180 seconds** Show a commentary update after a ball and verify a top-scorer answer against the card. Open administrator metrics. Explain the Redis outage and terminated leader in [the load harness](SCALING.md). End with the measured sample sizes and [capacity assumptions](CAPACITY.md).

## Decision review

|Problem|Choice and rationale|Alternative and cost|Failure and verification|
|---|---|---|---|
|Concurrent scoring|PostgreSQL transactions and constraints enforce related writes|A document aggregate simplifies reads but creates contention on one large document|Rollback and restart in test:cricket|
|Stream continuity|Native WebSockets and durable cursors give explicit ordering|Socket.IO provides rooms and retry conveniences with its own protocol|Lost connection in test:ws|
|Fast discovery|Outbox plus Redis wakes multiple gateways cheaply|Polling alone increases steady queries or delay. A durable broker adds operations|Redis interruption in test:scale|
|Single writer|PostgreSQL leadership ties ownership to the database|A separate lease service requires fencing|Kill leader in test:scale|
|Fair cutoff|Shared submission locks plus unique keys allow parallel fans|A serialized queue needs its own cutoff order|Duplicate and deadline races in test:predictions|
|Identity|Bearer JWT and current database user support revocation by user removal|Opaque sessions need session storage. Current-user checks cost a read|Forged roles and deletion in test:auth|
|Generated text|Constrained choices and background jobs bound effects on the feed|Free-form synchronous text risks invented facts and stalls|Timeout and restart in test:ai|
|Chat safety|Moderate before storing. Shared limits cover both gateways|Post-publication review exposes rejected material. Prechecks add latency|Unavailable provider and abuse in test:chat|
|Offline use|Service worker and local match state survive refresh|Network-only pages simplify invalidation but fail offline|Stale view and recovery in test:web|
|Alerts|Web Push with server-held signing material reaches opted-in devices|Open-tab alerts are simpler and miss background fans|Expired subscriptions in test:push|
|Hosting|Single Compose host keeps services and upgrades together|Managed replicas add cost and isolation|Host failure takes down both gateways. Rehearse restore and release smoke|

## Questions and answers

1. **How does a returning fan receive missed balls?** Send the last contiguous seq as since. Read greater sequences in ascending pages, then keep following the same stream.
2. **What closes the replay race?** A live notification wakes the ordered reader. It cannot bypass an older page. Rechecking persisted history catches a commit even when its wake-up was missed.
3. **Why only advance a contiguous cursor?** Saving 43 after 41 would permanently skip 42 on reconnect.
4. **How are invented statistics prevented?** Resolve supported questions against stored cricket facts, constrain model choices and render verified values. Unsupported topics get a refusal.
5. **What breaks first at 100,000?** Check connection limits first, then snapshot reads and burst bandwidth. A 1 KB broadcast alone moves 100 MB.
6. **Why PostgreSQL over MongoDB?** Foreign keys, composite uniqueness, row locks and transactional multi-table writes directly express the scoring invariants.
7. **Why native WebSockets over Socket.IO?** Browser interoperability and exact frame control suit the assignment. The application owns retries and synchronization.
8. **Why Redis if balls are persisted?** A cheap wake-up reaches subscribers on independent processes without waiting for polling.
9. **What if a notification disappears?** The persisted row remains readable. Periodic reconciliation repairs the gap.
10. **What if simulation crashes immediately after commit?** A successor resumes from saved state. Pending outbox work survives independently.
11. **How are duplicate predictions prevented?** A composite database key admits one fan entry per target over even across processes.
12. **What prevents late entries?** Check the persisted window under locks shared with the writer protocol. The first delivery closes it.
13. **What about an opening wide?** It starts play and closes admission even though it does not consume a legal ball.
14. **How is scoring exactly once?** Transactional settlement guards previously settled entries. Retrying cannot apply a second award.
15. **What if a chase ends early?** The partial over settles on actual runs. Unstarted future overs are void.
16. **Why use background workers?** Provider latency and retry delays should never hold a match lock.
17. **What if inference fails?** Verified local text keeps commentary useful. Moderation fails closed and callers can retry later.
18. **How are multiple simulators prevented?** A PostgreSQL advisory lock elects the active writer. Losing its session releases ownership.
19. **How would scaling evolve?** Cache shared reads, partition fan-out by match and region and retain a fenced authoritative writer.
20. **What would change for production?** Separate migration and runtime roles, isolate failure domains, monitor externally and rehearse restores before promising availability.
21. **Why distinguish legal balls and seq?** Extras can create new events without advancing the over.
22. **Why persist simulation state?** Restart must preserve batters, innings and progress without replaying random decisions differently.
23. **What does the outbox guarantee?** Either delivery and publication intent both commit or neither does.
24. **Can publication occur twice?** Yes. A crash after publish before acknowledgement permits retry. Sequence checks absorb duplicates.
25. **Why expire a claim?** Another dispatcher can recover work abandoned by a dead process.
26. **Can a sequence reset each cycle?** That would confuse returning clients. Keep the stream monotonic and scope standings by cycle.
27. **How do side events recover?** Reconcile commentary, standings and other views from HTTP. Ball seq alone cannot prove those views are current.
28. **What about a slow receiver?** Bound buffered output and disconnect lagging sockets so they can replay later.
29. **What does a 1012 close mean?** A service restart. Reconnect with backoff and the saved cursor.
30. **Why Argon2id?** A salted memory-hard password hash raises the cost of offline guessing. Verification uses the encoded parameters.
31. **Is the client role sufficient?** No. The server verifies the token and checks the current database role.
32. **How do 401 and 403 differ?** Missing valid identity gives 401. An authenticated fan lacking admin permission gets 403.
33. **Why limit chat in Redis?** Atomic shared checks stop a user gaining a fresh allowance by switching gateways.
34. **Why return 422 for abuse?** The request is structurally valid but the content fails moderation. Provider outages are a different condition.
35. **How does commentary stay aligned?** A delayed result references its original ball sequence instead of whichever ball is newest.
36. **Why distinguish fallback text?** Readers can see when a verified local line replaced model selection. Operators can track degraded service.
37. **What protects push credentials?** Only the application public key goes to subscribing browsers. The server signs with the private key.
38. **What if voice is unavailable?** Keep typed questions available and avoid requiring microphone permission to view scores.
39. **What does offline mean?** Previously saved public information can be read. It cannot establish the current prediction deadline.
40. **How is load measured?** Compare received sequences against durable history, exclude replay from live latency and report percentiles and maximum separately.
41. **Why test two processes?** A single process can mask accidental reliance on local state. Separate gateways must converge after a writer dies.
42. **Why separate liveness from readiness?** A process can answer HTTP while shared dependencies are unavailable. Routing needs dependency checks.
43. **Does a fresh heartbeat prove correctness?** No. Compare persisted and published positions and verify actual client reception.
44. **Why run a release smoke test?** Container paths, Linux binaries, browser asset routing and proxy upgrades can fail after unit tests pass.
