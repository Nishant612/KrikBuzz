# Run Krikbuzz on Render Free

Use the [Blueprint](../render.yaml) for a single Node 24 web service. Express serves the compiled web app and API on the same origin as /ws. The worker shares the same process and stops when the service sleeps. Keep the existing Supabase and Upstash projects. No extra worker, disk, database or payment integration is provisioned.

For an existing Docker service, see [the default hosted image and environment settings](SUBMISSION.md).

## Publish and connect

1. Run pnpm check and confirm git status excludes .env, .env.release, logs, private keys and local configuration. Include the public supabase-ca.crt, pnpm-lock.yaml, render.yaml and Prisma migrations. Push your own GitHub repository.
2. Check the GitHub Actions run. On [Render](https://dashboard.render.com/), choose New → Blueprint and connect that repository. Verify the preview lists one Free web service. Do not enable paid upgrades or overages.
3. Supply the requested values from your private environment through Render's secret fields. DATABASE_URL uses the transaction pooler on 6543. DIRECT_URL uses the session pooler on 5432. Keep sslrootcert=supabase-ca.crt relative to the repo root. REDIS_URL uses rediss. ADMIN_EMAIL identifies the existing owner. GROQ_API_KEY and GROQ_MODEL must be from a free project. GEMINI_API_KEY and GEMINI_MODEL configure backup inference when AI_FAILOVER is true. SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY enable the browser auth flow. Never use a service-role key. The Blueprint generates JWT_SECRET. Keep it stable for subsequent deploys.
4. The current Supabase database already has migration 202612250007_live_call. For a different database, initialize it with pnpm db:migrate and pnpm db:seed from a trusted local terminal before starting the host. Never publish the seed password. For notifications, add VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY and VAPID_SUBJECT together.
5. Stop local copies of the simulator and worker before switching permanently. Apply the Blueprint. Automatic redeploys are off. Use Manual Deploy for subsequent releases. Open /api/ready and expect ready. Check /scorecard on refresh, /api/matches for lastSeq equal to latest.seq and the live card for a matching line. Verify a fan cannot use owner controls. Check worker health in the owner dashboard.
6. In Supabase Auth, set the site URL and allow the exact HTTPS root URL with trailing slash. Keep localhost for development. Configure the Google provider and OAuth callback in Supabase before setting SUPABASE_GOOGLE_ENABLED=true. Test a login with a real inbox you control. Provider settings alone cannot prove delivery.

## Operating limits

[Render Free](https://render.com/docs/free) sleeps after 15 minutes without inbound traffic. Allow about a minute to wake. During sleep the simulator and jobs stop. The next process resumes the saved state. There is no guarantee of continuous three-second updates on a sleeping or saturated host. Monitor database storage, outbound traffic, Redis commands and model quotas. Avoid uptime pings and leave billing disabled. Suspend the service in Render to stop usage.

[Blueprint fields](https://render.com/docs/blueprint-spec) · [Node runtime](https://render.com/docs/native-runtimes)
