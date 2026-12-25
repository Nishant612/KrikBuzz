# HTTP and WebSocket contracts
Implemented public GET /api/health returns HTTP 200 with exactly {"status":"ok"}. GET /api/ready returns 200 with {"status":"ready"} or 503 with {"status":"unavailable"}.

Reserved paths in packages/shared/src/index.ts follow the master prompt. Auth, simulation intake, matches and ball history are live. Native WebSockets are live. See WEBSOCKETS.md for events, ordering and close codes. Predictions and the leaderboard are live. Chat is implemented and Groq moderation verified. Ask is live.
- POST /api/auth/signup accepts email, password, name. POST /api/auth/login accepts email, password. Both return token and user.
- GET /api/matches includes demo. GET /api/matches/:id/balls?since=<seq> returns balls in ascending sequence, exclusive and untruncated.
- /ws?matchId=<id>&since=<seq> uses native WebSockets. Deliveries include type ball and increasing integer seq.
- POST /api/matches/:id/predictions accepts innings, over and bucket (0-5, 6-10, 11+). Assume one-based over numbers. GET /api/matches/:id/leaderboard returns rankings.
- POST /api/matches/:id/chat accepts text. POST /api/matches/:id/ask accepts question and returns answer.
- POST /api/matches/:id/simulate requires admin.


## Phase 1
Signup returns 201 and login 200 with token and user (id, email, name, role). Names are trimmed to 1–80 characters. Passwords require 8–128 characters. Emails are trimmed and lowercased. Extra fields yield 400. Duplicate email returns 409. Bad credentials return 401. Combined signup and login limit is 20 attempts per IP per minute with 429 and Retry-After. Redis outage returns 503. JSON body limit is 16 KiB.
GET /api/auth/me returns user. Send Authorization with Bearer and a space before the JWT. POST /api/matches/:id/simulate returns 401 for invalid authentication, 403 for FAN, 404 for unknown match as ADMIN and 202 with requestId and pending status for accepted requests. The simulator consumes accepted requests asynchronously. Errors use a JSON error string.


## Phase 2
GET /api/matches returns {matches:[...]} with demo, lastSeq, cycle, teams, result and innings scorecards. Result is null during play, then home, away or tie. GET /api/matches/demo/balls?since=0 returns {balls:[...]} across cycles. The query defaults to zero. Nonnegative safe integer cursors are exclusive. Invalid cursors return 400, unknown matches 404. Each ball includes seq, cycle, innings, one-based over, batter, bowler, play, runs, legal, freeHit, wicket, cumulative score, wickets, legalBalls, endOver, endInnings and result. See CRICKET.md for rules.



## Phase 4
See [prediction requests, responses and status codes](PREDICTIONS.md). GET /api/matches includes predictionWindow. POST /api/matches/:id/predictions accepts innings, over, bucket and optional cycle. GET /api/matches/:id/leaderboard returns cycle, leaderboard, me, predictionWindow and predictions.


## Phase 5
POST /api/matches/:id/chat takes a Bearer token and a JSON text field. GET on the same path returns public approved history. See [chat contract and status codes](CHAT.md).


## Phase 6

POST /api/matches/demo/ask accepts {"question":"What is the score?"} and returns answer, source, cycle, asOfSeq, tool and route. GET /api/matches/demo/summaries?cycle=1 returns summaries. Ball history includes commentary and commentarySource. See [validation and examples](AI.md).


## Readiness in Phase 8

The existing GET /api/ready contract also checks the gateway publisher, subscriber and drain state. The standby simulator can serve traffic and is ready without owning the simulation lock. GET /api/health remains the process liveness probe.

## Phase 9

GET /api/matches/demo/push returns publicKey as a URL-safe base64 string or null when disabled. POST to the same path requires Bearer authentication and JSON. Submit endpoint plus keys containing p256dh and auth to register or refresh a browser. For status or removal submit endpoint and action set to status or remove. The response contains enabled for the requesting account. Removal is idempotent. Invalid subscriptions return 400, missing or invalid authorization 401, conflicting ownership 409 and disabled registration 503. The public response never contains private keys or other devices.

Voice transcripts are editable input to the existing Ask route. Only a user submission sends the text. Offline restoration resumes the existing WebSocket protocol from the saved lastSeq.

## Release operations

GET /api/admin/operations requires an administrator Bearer token. Missing identity returns 401, a fan receives 403. Success returns match (persisted, published, publishLagMs, pendingBalls, pendingCommentary), activeHere, redisReady and instances with id, age in seconds and data. Samples refresh every ten seconds. GET /api/ready returns 200 with {"status":"ready"} or 503 with {"status":"unavailable"} depending on the subscriber and infrastructure. Health stays independent.

## Browser sessions and delegation

API clients retain the documented Bearer contract. For the same-site web app, X-Krikbuzz-Session set to 1 opts into HttpOnly cookie authentication. Browser login and signup return the user only. GET /api/auth/me restores the session. POST /api/auth/logout clears the cookie. Access tokens expire at their original deadline.

POST /api/auth/signup-request accepts the signup fields and creates a fan with a pending request. POST /api/auth/access accepts requested as a boolean. POST /api/admin/members and POST /api/admin/role require both the ADMIN role and the configured ADMIN_EMAIL. Other admins retain operations and simulation access.
