# Match centre

## Run against the local API

Use Node 24 and the pinned pnpm release. From the repository root, follow [the setup steps](../README.md) through migration and seeding. Run each long-lived command in a separate terminal.

| Command | Purpose |
| --- | --- |
| `pnpm start` | Run the API, simulator, WebSocket gateway and outbox relay on port 4000. |
| `pnpm worker` | Produce commentary and three-highlight recaps. Without this process lines remain pending. |
| `pnpm web` | Open [the match centre](http://localhost:5173) using Vite. |

A fresh build is needed after changing shared contracts. Run `pnpm check` for the entire gate. Stop each foreground process with Ctrl+C.

Vite proxies /api and /ws to loopback port 4000. For a different local backend port set KB_PROXY_PORT for the web process. For separate hosting, set VITE_API_URL to the public HTTP(S) origin and VITE_WS_URL to the full WS(S) endpoint in apps/web/.env.local before building. Use TLS on public deployments, configure the API CORS origin and serve index.html for client routes. Vite validates endpoint formats. Never put API credentials, signing secrets or database URLs in frontend variables.

The local browser tests do not use external inference. For manual use, review [free-tier safeguards](AI.md) first. With GROQ_FREE_ENABLED=false, Ask uses local classification, commentary and recaps are labeled fallback, and chat rejects new messages when moderation is unavailable.

## Manual walkthrough

1. Open Live. Compare the teams, current score, legal overs, run rates and striker with GET /api/matches. Watch the chips distinguish extras, boundaries and wickets. Pause commentary, let a delivery arrive, then jump to live.
2. Select Scorecard to collapse or expand innings. Insights charts over totals and provides the same numbers as text. During the chase check the target, required rate and first-innings highlights.
3. Sign up with an email, display name and password of 8–128 characters. A successful login keeps the bearer token in memory only. Reloading requires a new login. An expired authenticated request reopens sign-in. Admin sessions also have a delivery request control. Authorization remains on the server.
4. Choose a bucket under Predict and lock it. Confirm the server acknowledgment. Check the prediction history and your rank after settlement. The first delivery locks its over even when illegal. The next eligible window can open at the same time.
5. Open Chat in two tabs. Only persisted, approved messages appear. Failed moderation leaves the draft editable. Ask AI accepts a question or a suggestion. Compare the answer with the recorded delivery number. Try asking for weather to check refusal.
6. Use the bottom navigation at phone widths. Tab through controls, use Escape to dismiss sign-in and try reduced motion. Take the open tab offline. The last score remains visible with a warning and predictions lock. Reconnect and check the timestamp and score. Use the [production PWA preview](PWA.md) to test offline reload and installation.

## Data and recovery

The initial PostgreSQL snapshot includes firstSeq and lastSeq for the current cycle. The shared native WebSocket client starts at lastSeq and enforces ordered replay. It reports live only after synchronization. Ball notifications coalesce before refreshing the authoritative scorecard. The client fetches incremental history, merges commentary by ballSeq and refreshes ancillary queries on their events. Background reconciliation recovers missed updates. Query keys separate cycles and signed-in standings. Readers see the newest 20 entries first, with bounded expansion to 320 commentary entries or the latest 50 approved messages. Reading older entries freezes the list until resumed.

React Router provides deep links. TanStack Query handles data and retries. Zustand tracks connection and session state. The UI uses React Hook Form, shared Zod schemas, Tailwind, a local Radix dialog following the shadcn pattern, Lucide, Framer Motion, a lazy Recharts bundle and locally served fonts. The crests and stadium are original SVG artwork.

## Reproduce browser checks

```powershell
pnpm --filter @krikbuzz/web exec playwright install chromium
pnpm check
pnpm test:web
```

Use loopback PostgreSQL and Redis with permission to create a temporary database. The harness applies migrations, seeds deliveries with the real engine, starts the API on an ephemeral local port and previews the production frontend on 4197. It injects deterministic moderation, local intent classification and quota fallback. The delivery controls exist only in the test harness. It closes the server and drops its own temporary database at the end. Playwright writes a fresh JSON report, screenshots and failure diagnostics under apps/web/test-results. The saved evidence location is [docs/phase7](phase7/). Automated accessibility checks supplement manual keyboard and screen-reader testing.

