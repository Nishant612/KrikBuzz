# Phase 6 · Commentary, Ask the Match and recaps

## Live delivery

The simulator commits the score first. With inference enabled the worker fills pending commentary and emits a separate event. HTTP history includes the stored line and source. Offline demos can use immediate labelled fallback.

## Run locally

Follow the root README through migration and seeding. Start the API with `pnpm start` and leave `pnpm worker` running in a second PowerShell terminal. Stop each with Ctrl+C. Both read the root .env at startup. The simulator and Ask operate independently of the worker. A stopped worker leaves pending commentary null and recaps absent until it resumes.

For fully local operation set AI_PROVIDER=groq, GROQ_FREE_ENABLED=false and AI_FAILOVER=false. To enable inference, first confirm that the organization owning the key is on Free in the Groq console. Set GROQ_FREE_ENABLED=true, AI_PROVIDER=groq, GROQ_MODEL=openai/gpt-oss-20b and GROQ_API_KEY locally. Restart both processes. Never use a paid key. The switch is an operator confirmation and cannot inspect billing or prevent charges on a paid account. Disable it before changing plans. Keep secrets out of questions, logs and browser builds.

Each provider uses atomic Redis reservations shared across instances. See [submission configuration](SUBMISSION.md) for the Render limits. Local defaults are lower. Each commentary request leaves three requests per minute available to interactive features where the configured limit permits.

## Commentary voice

The model composes an exact lead, delivery call, optional verified context and score ending per ball. The server checks every clause and the batch length. Invalid output cannot introduce scores or player names.

Fallback favors the expressive call for boundaries, wickets, free hits, consecutive dots and the closing chase. Other deliveries rotate by sequence number. The worker leaves existing commentary intact. Restart the worker after building to hear the new style on future deliveries.

## Inspect a live match

Use a third PowerShell terminal with the API port configured in .env.

```powershell
$base = 'http://localhost:4000/api/matches/demo'
Invoke-RestMethod "$base/ask" -Method Post -ContentType 'application/json' -Body '{"question":"Who is the top scorer?"}'
Invoke-RestMethod "$base/ask" -Method Post -ContentType 'application/json' -Body '{"question":"What is the weather at the stadium?"}'
(Invoke-RestMethod "$base/balls?since=0").balls | Select-Object -First 5 seq,score,wickets,commentary,commentarySource
(Invoke-RestMethod "$base/summaries?cycle=1").summaries | Format-List
```

Compare against the scorecard at the same sequence. Try “Arin Mehta stats?”, “First innings over 3”, “Last 3 balls”, “What is the required run rate?” and “Leaderboard?”. Stop the worker, watch the score advance and restart it to verify backfill.

## Grounding and recovery

POST /api/matches/demo/ask accepts only a trimmed question of 1–300 characters. Invalid input returns 400, unknown matches 404, throttling 429 with Retry-After and unavailable rate limiting 503. Successful responses include answer, source, cycle, asOfSeq, tool and route. Route identifies Groq classification or local rules. Only the question goes to the classifier. It can return a whitelisted intent, never query text or numbers. The backend extracts arguments and reads a consistent read-only PostgreSQL snapshot. Scores, leading batter and bowler, player figures, recent deliveries, over totals, rates, boundaries, results, partnerships and prediction standings use server templates. Unsupported requests receive an unavailable answer. Questions concern the active cycle.

The worker scans committed balls with no commentary and pending innings_complete records every 800 ms. BullMQ uses stable IDs and concurrency two. Each lane discovers the oldest pending work first. The selected provider composes each commentary line from verified clauses and selects two verified recap highlights. A recap contains the final score plus two distinct verified facts. Worker requests allow 7.5 seconds per provider. Ask and chat allow four seconds per provider. Transient failures and invalid selections get three attempts with exponential backoff starting at one second. Exhaustion publishes deterministic output. Monitor worker warnings, attempts, duration and source. Failed jobs retain up to 50 entries and become eligible for rediscovery after 60 seconds.

Writes and outbox events commit together. Deduplicate commentary by ballSeq and recaps by cycle and innings. Display source=ai as AI commentary and source=fallback as deterministic. Recover via ball history and GET /api/matches/demo/summaries, optionally with a positive cycle. Empty summaries mean no completed recap for that cycle. Responsive presentation belongs to Phase 7.

Run `pnpm check` and `pnpm test:ai` with local Docker services. The latter uses a temporary database, real BullMQ, Redis, HTTP and WebSockets, and a controlled provider. No inference credentials are required.
