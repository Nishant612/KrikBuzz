# Chat and moderation

## Setup
The root .env selects AI_PROVIDER=groq, GROQ_API_KEY and GROQ_MODEL=openai/gpt-oss-20b. Restart the API after editing. Keep keys private and outside VITE_ settings. Run pnpm build followed by pnpm check:groq for metadata only. The optional pnpm check:groq --live sends two synthetic moderation examples and consumes provider quota. Obtain billing approval first if applicable. See [Groq structured output](https://console.groq.com/docs/structured-outputs). The API uses only Groq. Verify Free plan membership before setting GROQ_FREE_ENABLED=true. See [shared limits](AI.md).
## Free usage

Every attempt passes the same user limiter and local vetoes. The gateway reuses a validated approval for identical text for up to six hours, with a maximum of 1,024 entries in memory per process. A change in punctuation or case requires its own verdict. Identical simultaneous requests share one moderation call. Provider failures and denials are never cached. When no eligible approval or budget exists, the API returns 503 without saving the message. See [shared limits](AI.md).

## Manual test
Start Docker, run docker compose up -d --wait, pnpm db:migrate and pnpm start. Follow MANUAL_AUTH.md to obtain a fan token privately. Open the WebSocket described in WEBSOCKETS.md in two tabs. Log messages with type chat. Use a private REST client and send POST /api/matches/demo/chat with JSON content and Authorization Bearer followed by the token.

```json
{"text":"Kya six maara! Great batting!"}
```

Expect 201 and a message object with type, id, matchId, name, text and createdAt. IDs are decimal strings to preserve PostgreSQL bigint precision. Each connected gateway publishes the committed event with eventId chat:<id>. Deduplicate by id and sort numerically using BigInt. Live chat events are independent of delivery seq. Render text and names with React text children or textContent, never as HTML. Frontend rendering belongs to Phase 7.

GET /api/matches/demo/chat is public and returns up to 50 approved messages in ascending ID order. Pass ?before=<nextBefore> to load older messages until nextBefore is null. Re-fetch on reconnect and merge by ID. An invalid cursor returns 400. The demo feed is scoped to the persistent match across cycles.

| HTTP | Meaning |
|---|---|
|400|Invalid JSON shape, extra fields, empty or oversized text, controls or angle brackets|
|401|Missing or invalid caller for POST|
|404|Unknown match|
|422|Blocked by moderation. No public record or broadcast|
|429|Too many attempts. Retry-After is in seconds and retryAfterMs in milliseconds|
|503|Rate limiting or moderation unavailable. Nothing published|

## Processing
The server validates a single trimmed plain-text field of 1–500 UTF-16 code units. It checks match existence before spending quota. A Redis Lua script removes timestamps older than or equal to ten seconds, counts entries and atomically inserts a unique request ID using Redis server time. One authenticated user can make five valid attempts across instances and matches in a rolling ten seconds. Denied and provider-failed attempts consume a slot to bound provider load. Rate-limited requests do not extend the window.

Only the text is sent to the configured provider, as untrusted JSON separate from the system instruction. Never post private information. The adapter uses the Google API key header, a seven-second deadline and at most eight in-flight calls per process. The structured verdict requires allowed, category and reason. Zod rejects inconsistent responses. Local checks can veto an approval but cannot approve a message independently. A provider safety block is treated as a denial. Malformed results, outages and missing credentials return 503. Logs contain timing, request IDs and outcomes without message text, provider bodies or credentials. Classifiers can still misinterpret language, so verify real examples before release.

The SQL statement takes a transaction-level advisory lock per match before allocating the message ID. Approved message and outbox writes commit together. This keeps cursor ordering consistent without holding database locks during AI requests. The existing relay publishes to Redis after commit. Active sockets subscribe to demo only; additional match gateways are outside the current simulator scope.

## Automated tests
pnpm check covers request validation, Hindi and Hinglish examples, structured verdicts, local vetoes and adapter failures. pnpm test:chat starts two isolated API processes with independent pools, real PostgreSQL, Redis, native WebSockets and a deterministic test-only moderator. It requires the local CREATE DATABASE permission and removes its uniquely named database. Synthetic provider tests do not measure live provider accuracy. There is no test provider switch in the production server.


## Verification status
Phase 5 passed both live Groq classification cases and the separate two-process chat suite. See [recorded evidence](TESTING.md#phase-5-completion). Live checks consume quota and are excluded from CI.

