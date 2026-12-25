# Manual authorization walkthrough
Follow the README setup and keep pnpm start running. In a **local, unsynced** API client use http://127.0.0.1:4000. Disable request history for secrets. Send JSON with Content-Type application/json. Never put credentials in the URL. This walkthrough creates a fan and a pending admin request. For automatic cleanup use pnpm test:auth instead.

1. POST /api/auth/signup with the following shape. Substitute a fresh email and a unique disposable password.
```json
{"email":"fan@example.com","password":"<your test password>","name":"Test Fan"}
```
Expect 201, a token and user.role FAN. Look for exactly id, name, email and role on user. Repeat with uppercase email for 409. Add a role field with ADMIN for 400.
2. POST /api/auth/login with only email and password. A wrong password yields 401. Correct credentials return 200. Keep the token private in memory.
3. GET /api/auth/me using Authorization header Bearer followed by a space and your token. Check the returned user. Change a character in the middle of the signature and repeat for 401.
4. POST /api/matches/demo/simulate with no body and no authorization for 401. Use the valid fan token for 403. This separates identity verification from permission checks.
5. Login again using the administrator credentials you entered in .env. Use the new Bearer token on the same POST. Expect 202 with status pending and a requestId. Inspect SimulationRequest using DATABASE_DESIGN.md. With Phase 2 running, the simulator processes the command and records processedAt. The HTTP response only confirms intake.
6. For expiry, signature, concurrent duplicate, deleted account and rate limit cases run pnpm test:auth with local services running. It uses real HTTP via Supertest, temporary test identities and isolated Redis keys. It removes its fan and request. Redis counters expire within 60 seconds.

## Where the local URLs came from
scripts/setup.mjs reads .env.example, creates three independent random 32-byte values and substitutes each placeholder everywhere it occurs. It refuses to replace an existing .env. Docker Compose reads the same file to initialize local services. The API runs on the host, so its addresses use loopback and the published ports.
- PostgreSQL uses postgresql://USER:PASSWORD@127.0.0.1:5432/DATABASE. Both URLs are identical locally because the application and migrations connect directly.
- Redis uses redis://:PASSWORD@127.0.0.1:16379. Docker forwards this to 6379 in the container. The empty username uses the default Redis user.
- JWT_SECRET signs tokens locally. It is independent of the two passwords. ADMIN_PASSWORD is your separate app login.
- docker compose ps shows the port mappings. pnpm check:phase1 checks local consistency. pnpm test:infra actually connects.

For managed services use credentials you provision in the provider console. A pooled runtime URL and direct migration URL may differ. Percent-encode special characters in URL credentials and follow provider TLS settings. Changing .env alone does not change a previously initialized PostgreSQL role or existing admin password. Never reuse these development credentials for deployment.

