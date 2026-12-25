# Predictions and current-cycle standings

## Try it locally
From the repository root run docker compose up -d --wait, pnpm db:migrate, pnpm build and pnpm start. Use the fan login in [MANUAL_AUTH.md](MANUAL_AUTH.md) with a local REST client. Keep your JWT private.

1. GET /api/matches and read matches[0].predictionWindow. A null window means no over is accepting entries. Wait for prediction_open or refresh. The window opens on the first delivery of the preceding over. Each fresh cycle starts with a delivery, so over 2 is the first available first-innings prediction. The chase's first over opens when the first innings ends.
2. POST /api/matches/demo/predictions using Authorization Bearer and your fan token. Use the actual innings and over from the open window. This example assumes the fifth over is open.

```json
{"innings":1,"over":5,"bucket":"6-10"}
```

The original three fields remain sufficient. In the application, also copy the positive integer cycle from the window. The server resolves the authoritative cycle under lock. An explicit stale cycle returns 409. Without a cycle, an old request whose innings and over happen to match a new window is indistinguishable from a fresh entry and applies to the current cycle.

3. Expect 201 and a prediction with null points. Repeat immediately for 409. Other errors include 400 for invalid fields or buckets, 401 for missing or invalid authentication and 404 for an unknown match. A first delivery closes the window even if the legal ball count remains zero.
4. GET /api/matches/demo/leaderboard with the same token to inspect predictions, me, predictionWindow and leaderboard. The public response contains the current cycle and top 50 with no personal predictions. A supplied invalid token yields 401. Unranked fans have null me until their first settlement. An authenticated viewer can see their own rank beyond 50.
5. Follow [the WebSocket walkthrough](WEBSOCKETS.md). A prediction_open or prediction_locked carries cycle, innings and over. A voided window sends prediction_locked with voided true. A leaderboard_update contains the settled innings, over, cycle, runs, actual bucket and top ten. Refresh the HTTP board after reconnect and on cycle reset. Auxiliary messages are live notifications and can arrive out of order. Use eventId for deduplication and the current HTTP snapshot for authoritative state.

## Rules
All runs including extras count. Either adjacent bucket is interpreted as “the next one”. Settled predictions score as follows.

| Fan choice / actual runs | 0–5 | 6–10 | 11+ |
|---|---:|---:|---:|
| 0-5 | 10 | 3 | 0 |
| 6-10 | 3 | 10 | 3 |
| 11+ | 0 | 3 | 10 |

An innings ending partway through an over settles that over against the actual total. An upcoming over that never starts is void and excluded from attempts. Zero points still count as a settled attempt. Accuracy is the percentage of settled attempts that scored 10, rounded to two decimals. Ties use points descending, exact hits descending, fewer attempts, then ascending user UUID. Each match cycle starts a fresh competition.

## Concurrency guarantees
The simulator and submission both lock Match before Over. Submissions use shared row locks so independent fans can proceed together. The simulator's exclusive match lock skips a busy tick and retries. A fan waiting behind a delivery sees the committed window after the lock clears. The composite prediction primary key decides concurrent duplicates. The first delivery sets lockedAt and opens the next eligible window in one transaction.

Settlement claims only a locked, unfinished over with a recorded final ball. The conditional update stamps settledAt and finalRuns. A single SQL statement scores null points and updates Standing only for newly scored rows. The same transaction stores the top-ten event and the delivery. A failed outbox write rolls all of them back. A retry after commit finds no claim. The ranking index supports bounded top queries and the viewer query counts only users ahead of that viewer. Repeated HTTP reads use a consistent snapshot per request.

## Verification
Run pnpm check then pnpm test:predictions. The integration suite creates and removes a uniquely named local PostgreSQL database, runs migrations, signs test fans in through the auth service and uses HTTP, Redis and a real WebSocket. It requires local CREATE DATABASE permission. It controls simulated delivery seeds only in that database. No external credentials are needed.
