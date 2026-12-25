# Krikbuzz Live submission guide

## Deploy the existing Render Docker service

1. Deploy the revision containing the final hosted stage in Dockerfile. Use the repository root as the build context and ./Dockerfile as the Dockerfile path. Leave the Docker Command override empty. The image starts node apps/api/dist/hosted.js. The named edge stage is only for multi-container Compose. No SITE_ADDRESS or Caddy override is needed.
2. In Environment, select Add variable and Import from .env. Use your private Render environment file. Resolve duplicates with the new values. Remove stale localhost overrides for CORS_ORIGIN, VITE_API_URL, VITE_WS_URL and PORT. Render supplies PORT and RENDER_EXTERNAL_URL. The same host serves the site, API and WebSocket. The fresh JWT secret signs out old sessions. Keep the credentials out of the repository and screenshots.
3. Use /api/health for the health check. After deploying, confirm /api/ready returns ready, then check /api/matches twice for a growing demo lastSeq. Readiness verifies infrastructure, not continuous scoring or AI. No new schema migration is needed for the configured database. A fresh database needs migrations and admin setup.
4. On the machine with dependencies installed, run the following from the repository root, replacing the example with your own live service.

    node apps/api/test/public-feed.mjs https://YOUR-SERVICE.onrender.com

The probe verifies 50 clients, 500 ordered live frames, a three-ball reconnect and HTTP history. It measures the time between first and last receipt. Common network latency is excluded. Use the local ws-load test for elapsed time from the start of the database write. Neither is proof of the evaluator's exact public latency.

## AI and costs

The submission configuration enables per-delivery commentary. For a continuous match at roughly 2.8 seconds per delivery, expect about 31,000 deliveries daily. Batching, provider quotas, errors and sleep affect actual use. The app permits up to 35,000 Groq attempts and 100 Gemini attempts in a rolling 24 hours. These are application limits, not provider entitlements or spending controls. Review provider pricing and account limits before deploying. A free instance can sleep after 15 minutes without inbound traffic. Use an always-on instance for a strict continuous demo. No paid plan has been selected.

The provider receives verified cricket clauses for commentary. For Ask and moderation it receives the submitted question or message. Gemini is configured as backup. Its live test returned 403. Check the key's project, model access and restrictions before relying on it. An HTTP 403 pauses that provider for 60 seconds. Groq is the verified primary. Check the Groq project associated with GROQ_API_KEY and the configured openai/gpt-oss-20b model. Search service logs for AI validated and AI unavailable. The admin endpoint /api/admin/operations exposes process counters. Two heartbeats may report the same counters in hosted mode. Do not sum them.

## Interview walkthrough

**Reconnect.** A client keeps its last applied sequence. On reconnect it sends since. The gateway reads the PostgreSQL high-water mark and pages through committed deliveries in order. New notifications raise the target while replay is in progress. Only the next sequence can be applied. A slow reader is isolated and can reconnect. Redis wakes the other gateways, while periodic reconciliation recovers missed signals.

**Grounding.** Each delivery commits before inference. A worker composes commentary using validated clauses, exact player names and a verified score. Bad or missing output is retried or labelled fallback. Ask selects an approved tool. PostgreSQL supplies the numbers from a consistent snapshot. Unsupported questions are refused. The score continues during AI outages. Unapproved chat fails closed.

**Scaling.** The gateway rejects upgrades once it holds 10,000 peers. At 100,000 fans, one instance cannot accept the load. Use multiple gateways with headroom, Redis notifications, bounded socket buffers and one authoritative writer. Test connection churn, replay reads, memory, event loop delay and network throughput. Chat moderation and provider limits need separate capacity planning.

**Live demo.** Open two browsers, predict before the next over, disconnect one browser for three balls, then reconnect and compare sequences. Ask for the top scorer and then the weather. Demonstrate a safe chat message, a blocked message and an innings recap. Finally test offline reload, microphone consent and a real wicket notification on a supported phone.

[Render Docker](https://render.com/docs/docker) · [Environment import](https://render.com/docs/configure-environment-variables) · [Free instance limits](https://render.com/docs/free)

## Local verification, 25 December 2026

- pnpm check passed 79 tests, lint, TypeScript and the production web build.
- Both database writers passed nine Playwright tests. Voice and push used simulated device facilities.
- Fifty clients received 1,050 of 1,050 frames including 40 replayed, with no ordering errors. The atomic writer peaked at 344.79 ms and the regular writer at 417.53 ms in the final tests. One earlier run with concurrent Docker work reached 1,078.47 ms. The public URL has not been measured.
- Prediction races, cutoff on extras, scoring, chat limits across two processes, auth, role enforcement, restart, push retries, AI retry and three-highlight tests passed against disposable infrastructure.
- The combined hosted server passed the public-feed script locally. Simulated HTTP 429 triggered backup for both commentary and Ask. Live Groq validated three synthetic requests and reported 868 total tokens. The configured Gemini key returned HTTP 403.
- The default Docker image built and started node apps/api/dist/hosted.js. The homepage returned 200 and readiness passed. Fifty clients saw 500 ordered live frames with a maximum arrival spread of 41 ms. The reconnect probe verified three missed balls against HTTP history.
