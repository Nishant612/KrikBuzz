# Implementation plan
Each phase depends on its predecessor. Run lint, type checks, tests and build at each gate. Add contract tests as endpoints land.
0. Workspace and infrastructure. Clean frozen install, strict builds, CI, validated configuration, sanitized logs, exact health response and live PostgreSQL and Redis checks.
1. Prisma migrations and roles. Test normalized unique email, Argon2id, JWT expiry, fan-only registration, protected simulation and 401/403 responses.
2. Engine and simulator. Verify seeded T20 scoring, illegal deliveries, innings transitions, single leadership, restart recovery, transactional outbox and continuous demo with at most three seconds between deliveries.
3. Native ws. Replay PostgreSQL history while buffering new events. Verify ordered handoff, gap recovery and every healthy client receiving every live delivery within one second at 50 connections.
4. Predictions. Race submissions against first delivery including extras. Enforce unique cycle/innings/over/user, settle once for 10/3/0 points and verify live rankings.
5. Chat. Verify persistence, moderation failures, 422 rejection and shared five-per-ten-second limit.
6. AI. Verify asynchronous commentary, labeled fallback, tool-grounded answers, unsupported question refusal and three verified innings highlights.
7. Responsive match centre. Exercise real data, accessibility, mobile navigation, recovery and error states in Playwright.
8. Two gateways. Demonstrate identical streams across instances, one simulator and recovery from Redis failure.
9. Bonuses after core tests pass. Verify offline replay, wicket push deduplication and voice with text fallback.
10. Release. Repeat failure and load tests at 50, 100 and where feasible 200 clients, verify public deployment, record metrics, rollback instructions and interview material.
Phase 1 local gate passed. Admin command intake verified. Engine execution remains Phase 2.

Phase 2 local gate passed. See CRICKET.md and TESTING.md. Phase 3 publication and native WebSockets remain pending.

Phase 3 local gate passed for 50 native clients. Two-process scaling, public deployment and UI integration remain later gates.

Phase 4 local gate passed. See PREDICTIONS.md and TESTING.md for both lock orderings, settlement and live ranking checks. Phase 5 requires separate moderation configuration.

Phase 5 local chat and synthetic moderation tests passed. Groq replaces Gemini. Key and model access verified. Phase 5 complete. Both live Groq verdicts passed on the Free plan. See CHAT.md.



## Phase 6

Local Phase 6 gate passed with a simulated provider. See [AI](AI.md) and [verification](TESTING.md). Live inference for the new prompts remains unverified.

Phase 7 local gate passed. See [Match centre](MATCH_CENTRE.md) for startup, architecture, manual checks and Playwright evidence. Offline status and reconnect are implemented. Offline reload and installation remain in Phase 9.

Phase 8 local gate passed. Two independently running gateways shared PostgreSQL and Redis. Single-writer election, Redis interruption, crash takeover, cross-instance replay and graceful drain passed with 50, 100 and 200 clients. See [SCALING.md](SCALING.md). Public infrastructure remains a release task.

Phase 9 local gate passed. See [PWA.md](PWA.md) for key generation, offline preview and device verification. Browser automation checks the installed service worker with simulated hardware and provider events. Live push delivery, installation on devices and microphone recognition remain manual release checks.

## Phase 10

Local release checks passed. See [evidence](release/README.md), [deployment and rollback](DEPLOYMENT.md), [demo](DEMO.md) and [interview preparation](INTERVIEW_PREPARATION.md). Public deployment and HTTPS/WSS verification remain open by request. Hosted CI and physical device checks are separate outstanding gates.
