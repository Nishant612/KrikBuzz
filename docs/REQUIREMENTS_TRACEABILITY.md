# Requirement tracking

[Submission verification](SUBMISSION.md)

[Earlier M1–M7 retest, free-tier limits and cloud timing](P0_VERIFICATION.md)

|Scope|Status|Implementation and evidence|
|---|---|---|
|Phase 0 infrastructure and engineering|Local checks passed|docker-compose.yml, apps/api/src, packages/shared, scripts, apps/api/test/app.test.ts, docs/TESTING.md|
|CI|Configured, hosted execution pending|.github/workflows/ci.yml|
|M1 roles|Verified with rollback tests and browser reload/logout|apps/api/test/roles-check.mjs, prisma/migrations, apps/api/src/auth, seed.ts and password.ts, apps/api/test/auth-check.mjs|
|M2 persistent feed|Verified locally|apps/api/src/cricket, prisma/migrations/202612230002_simulator, apps/api/test/cricket.test.ts and cricket-check.mjs|
|M3 realtime|Verified locally, 50 clients|apps/api/src/websocket, packages/shared/src/feed.ts, replay.test.ts, ws-load.mjs and docs/ws-load-50.json|
|M4 predictions|Verified locally|apps/api/src/predictions, cricket/store.ts, 202612230004_predictions, predictions.test.ts and predictions-check.mjs|
|M5 chat|Verified locally and with two live Groq verdicts|apps/api/src/chat, apps/api/src/ai, chat.test.ts, chat-check.mjs and CHAT.md|
|M6 AI|Local pass|pnpm test:ai, controlled provider and real queue. See AI.md|
|M7 interface|Verified in Chromium|apps/web, MATCH_CENTRE.md, phase7/playwright.json and screenshots|
|G1 horizontal scaling|Verified locally|Two API processes, single writer, Redis recovery and replay. See SCALING.md and scale-{50,100,200}.json|
|G2 innings highlights|Backend and UI verified|Three highlights, idempotent publication and mobile recap in phase7/mobile.png|
|Offline PWA|Verified in Chromium|Production service worker, offline reload, IndexedDB and three-delivery replay. See PWA.md.|
|Wicket push|Local checks passed|test:push and Playwright. Live device delivery pending.|
|Voice|Browser controls verified|Simulated recognition and playback, editable transcript and typed fallback. Physical microphone pending.|
|Deployment and final engineering|Local release verified, publication deferred|DEPLOYMENT.md, release/README.md, DEMO.md, CAPACITY.md and INTERVIEW_PREPARATION.md. Public HTTPS and WSS pending|












