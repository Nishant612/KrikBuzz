# Phase 6 · Commentary, Ask the Match and recaps

## Live delivery

The server refreshes a validated tone plan in the background. A new delivery includes its final commentary and source in the committed ball, snapshot and replay. The database trigger copies those fields into the history columns. Backfill jobs and deferred commentary events described below apply to older or imported deliveries with no line. A cold cache uses a local line immediately.

## Run locally

Follow the root README through migration and seeding. Start the API with `pnpm start` and leave `pnpm worker` running in a second PowerShell terminal. Stop each with Ctrl+C. Both read the root .env at startup. The simulator and Ask operate independently of the worker. A stopped worker leaves pending commentary null and recaps absent until it resumes.

For fully local operation set GROQ_FREE_ENABLED=false. To enable inference, first confirm that the organization owning the key is on Free in the Groq console. Set GROQ_FREE_ENABLED=true, AI_PROVIDER=groq, GROQ_MODEL=openai/gpt-oss-20b and GROQ_API_KEY locally. Restart both processes. Never use a paid key. The switch is an operator confirmation and cannot inspect billing or prevent charges on a paid account. Disable it before changing plans. Keep secrets out of questions, logs and browser builds.

Redis counts the entire app against the existing ceiling of **85 requests per rolling day** and **six per minute**. Non-chat calls stop at four in the current minute. Other tasks stop at 81 daily requests to leave space for style generation. Individual maxima are four style plans, ten recaps, fifteen questions and eighty chat moderation calls. These are shared ceilings, not guaranteed allocations. The previous worker's commentary calls count until they age out. Redis data loss can reset counters. Provider-side limits still apply. No paid fallback is configured.

## Commentary voice

Each delivery offers three readings. Index 0 gives a measured call, 1 an expressive call and 2 an analytical call. The model chooses two distinct tones for each of 19 cricket situations using a strict schema. Redis shares the validated plan for six hours. The worker maps each ball to a situation and alternates by sequence parity. Only tone indexes are cached. This is AI-directed template selection, not one model call per ball. The worker looks up the previous play in the same cycle and innings, and derives the chase target from the first innings of that cycle. A delayed job therefore sees the situation at delivery time. Wides and no-balls leave the legal ball count unchanged. A recorded result takes precedence over runs required or a future free hit.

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

The worker scans committed balls older than two seconds and pending innings_complete records every 800 ms. BullMQ uses stable IDs and concurrency two. Each lane discovers the oldest pending work first. Groq supplies a style guide and selects verified recap highlights. A recap contains the final score plus two distinct verified facts. Provider timeout is 7.5 seconds. Transient failures and invalid selections get three attempts with exponential backoff starting at one second. Exhaustion publishes deterministic output. Monitor worker warnings, attempts, duration and source. Failed jobs retain up to 50 entries and become eligible for rediscovery after 60 seconds.

Writes and outbox events commit together. Deduplicate commentary by ballSeq and recaps by cycle and innings. Display source=ai as AI style and source=fallback as deterministic. Recover via ball history and GET /api/matches/demo/summaries, optionally with a positive cycle. Empty summaries mean no completed recap for that cycle. Responsive presentation belongs to Phase 7.

Run `pnpm check` and `pnpm test:ai` with local Docker services. The latter uses a temporary database, real BullMQ, Redis, HTTP and WebSockets, and a controlled provider. No inference credentials are required.
