# Krikbuzz provider setup

Use the root .env for local development. Set equivalent secrets on your API host at deployment. Do not put any secret in VITE_ variables or the example file. Restart pnpm start after edits. Keep pnpm worker and pnpm web in separate terminals.

## Signup and roles

Use Sign in → Create account. Choose Fan or Admin request, then enter your display name, email and password. Password signup does not verify email ownership. Alternatively choose Use a verified email link and complete verification in the same browser. Both paths start with FAN access. A user can also request or withdraw admin access after signing in.

For an existing password account, select Request admin access when I sign in, or sign in first and click Request admin access. Wait for “Admin request submitted · Pending approval”. Requests appear inside Krikbuzz. There is no notification email to the admin. The verification email for a new account is a separate step.

Sign in using the seeded admin credentials. Open Manage roles above the match centre. Choose Pending requests, or enter an exact registered email and click Find account. Verify the account owner, then choose Make admin and confirm. Decline leaves a requester as a fan. Change to fan removes access. Only the administrator matching ADMIN_EMAIL can approve, decline or revoke access. Delegated admins can operate matches. Verify identity independently before granting access. Only grant this to trusted people.

The application stores roles in the public User table. Changing ADMIN_EMAIL or ADMIN_PASSWORD does not update an existing account. The seed command creates an absent administrator or verifies an existing one. It does not grant an existing fan admin access. Have the current owner promote the intended account before changing ADMIN_EMAIL, which protects the matching account from role edits. Do not change Supabase Auth system roles. The API reads the latest role on each authenticated request. The browser updates within about 30 seconds while active or after signing in again.

## Sign-in

Existing Krikbuzz email/password accounts continue to work. Their passwords are independent of Google passwords. A local account cannot be taken over by signing in with a matching email. Do not use an existing admin email to test a new fan account.

1. Open Supabase project settings and copy the sb_publishable_ key into SUPABASE_PUBLISHABLE_KEY. SUPABASE_URL should be the project URL. Never use a service role or secret key here.
2. In Authentication, allow http://localhost:5173/ and the exact deployed origin with a trailing slash as [redirect URLs](https://supabase.com/docs/guides/auth/redirect-urls). Keep email confirmation enabled and enable email signups.
3. For [Google](https://supabase.com/docs/guides/auth/social-sign-in/auth-google), create a web OAuth client in Google Cloud. Register the callback shown in Supabase, normally https://PROJECT_REF.supabase.co/auth/v1/callback. Enter the client ID and client secret in the Supabase Google provider and enable it. Set SUPABASE_GOOGLE_ENABLED=true in the root .env only when Google is enabled.
4. Configure [custom SMTP](https://supabase.com/docs/guides/auth/auth-smtp) for email delivery outside your Supabase team. Keep the confirmation link template. Open the sign-in link in the requesting browser.
5. Restart the API. The server checks Supabase identity for email links and Google. Password users sign in with their original credentials. The browser sends an HttpOnly JWT cookie with a fixed JWT_EXPIRES_IN lifetime (24h locally). Click the username and Sign out to clear it.

## Verification

The real match feed and billing routes and panels are disabled. No provider keys are required for them.

Run pnpm check to build and test. From the root, node --env-file=.env apps/api/test/roles-check.mjs uses a transaction and rolls back the temporary user and role changes. The current build passed 76 tests and the role checks. Browser checks covered both signup choices, existing admin login and protected-account lookup. No live signup email was sent.
