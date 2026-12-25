# Offline match centre, wicket alerts and voice

## Local setup

Use Node 24, the pinned pnpm version and Docker Desktop. Follow the [root guide](../README.md) for the initial .env and database seed. Keep the root .env private. No external credential is required for the PWA, voice controls or automated tests.

```powershell
pnpm install --frozen-lockfile
docker compose up -d --wait
pnpm db:migrate
pnpm check
```

**For real push only**, check whether VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY are already configured. Run `pnpm push:keys` once on a fresh installation with both fields empty. It uses web-push locally and refuses to overwrite an existing pair. Keep this pair stable across API and worker replicas. The browser retrieves just the public key over HTTP. The legacy VITE_VAPID_PUBLIC_KEY field can stay empty.

Set VAPID_SUBJECT to a monitored mailto address or HTTPS contact URL before deploying. The localhost placeholder is for development. The installed web-push library warns that Apple rejects a localhost subject. To disable push, leave all three VAPID fields blank. Partial or mismatched keys fail startup. Changing keys requires browsers to disable old subscriptions and enable them again.

In three separate terminals run the following commands. The environment overrides keep Groq disabled for this walkthrough. Existing chat moderation requires its own configuration.

```powershell
$env:GROQ_FREE_ENABLED='false'; pnpm start
$env:GROQ_FREE_ENABLED='false'; pnpm worker
pnpm preview
```

Open [the production preview](http://localhost:4173). Use this same origin for subsequent visits. The preview proxies the API and WebSocket. The Vite development server on port 5173 does not register the production service worker. Rebuild after code changes. Use HTTPS for hosted deployments and a production static host with SPA fallback, correct manifest and JS content types, and a root-scoped service worker. Vite preview is for local testing.

## Install and test offline

1. Load the match online. Wait for Connected and a populated scorecard. Use the bell menu to install when an install prompt is available, or use the browser's installation menu. On iOS use Share → Add to Home Screen.
2. Visit Scorecard. In browser developer tools confirm the active service worker under Application. Check IndexedDB → krikbuzz-public → snapshots. Note lastSeq and the update time.
3. Switch the browser network to Offline, reload the scorecard and open Insights. The score remains readable with an offline warning and a timestamp. A first-ever visit without cached assets needs a connection. Clearing site storage removes the snapshot.
4. Return online after a few deliveries. Inspect the WebSocket request and the synced message. The browser resumes from its saved sequence, retrieves the missed balls and refreshes the authoritative scorecard. A later match cycle replaces the previous one.

Workbox precaches built assets and serves index.html for known app navigations. API requests bypass precaching. A single IndexedDB transaction stores the public scorecard, current-cycle delivery history and last update for the API origin. An older tab cannot roll back the saved sequence. Authentication responses, tokens, personal standings, questions, chat and subscription keys are excluded. Offline form submissions fail immediately and are never queued for later delivery. Browser storage eviction or denied storage can remove offline availability.

## Wicket alerts

Sign in and select the bell, then **Enable wicket alerts**. The permission prompt follows this action only. If blocked, change the site's notification permission in browser settings. A successful opt-in persists for that browser after sign-out. Use the same account and browser to disable alerts. On shared devices, disable them before signing out. An already dispatched message can still arrive. A notification opens or focuses the demo match. To verify real delivery, allow notifications on the device and OS, keep the API, simulator and worker running and wait for a new wicket.

The API accepts HTTPS subscriptions for the configured Google, Mozilla, Apple and Windows push hosts. Browser support and network policy vary. Each endpoint has one owner. Changing owners requires removal by the existing owner. Never log full subscription endpoints or key material.

The independent worker reads committed wickets from PostgreSQL. It creates unique jobs per endpoint, match and sequence after the registration cursor. The scoring transaction never waits for a push provider. Workers claim up to eight jobs with SKIP LOCKED and a 30-second lease. Transient failures receive at most three attempts, and HTTP 404/410 removes expired endpoints. Unsubscribing cascades to queued jobs. The worker ignores wickets older than two minutes, requests a 60-second provider TTL and prunes old jobs hourly. A stable push topic, notification tag and 128 recent receipt IDs in IndexedDB suppress duplicates, including repeated worker events. Delivery is best effort. A provider acknowledgment does not guarantee that an OS displayed the alert.

## Voice Ask the Match

On a supported secure browser select Ask AI → Dictate question. Allow microphone access when prompted. Speak in English, then stop or cancel. Review and edit the transcript before pressing Send. It goes through the same grounded Ask endpoint as typed text. Read answer and Stop reading use browser speech synthesis when available.

Recognition uses the browser's standard or prefixed API with en-IN. Browser speech processing may use an online service. Krikbuzz does not upload or store microphone recordings. Permission denial, recognition errors and unsupported browsers leave the text field available. Speech synthesis and recognition support are independent.

## Regression checks

Run `pnpm test:push`, `pnpm test:web` and `pnpm test:ai` after `pnpm check`. These tests use local disposable PostgreSQL databases. The browser suite runs the production build. It uses real service-worker execution, Cache Storage, IndexedDB, WebSockets and API routes. It simulates the speech engine and push subscription provider, and intercepts OS notification display and click navigation. The push suite signs and encrypts locally with temporary keys. No live external messages or inference requests are necessary.

See [testing evidence](TESTING.md#phase-9). Device installation, real microphone recognition, Safari and background delivery through a live push service need separate device checks.
