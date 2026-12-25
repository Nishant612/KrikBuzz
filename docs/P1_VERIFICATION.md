# P1 verification

The simulator now writes commentary before publishing the score. The browser shows the latest line directly beneath the score and keeps the full commentary history. New balls use the current tone plan or an immediate local fallback. Only imported or older unannotated balls use delayed backfill.

| Check | Observed result |
| --- | --- |
| pnpm check | Lint, type checking, 76 tests and production web build passed |
| pnpm audit --prod | No known vulnerabilities with BullMQ 6.9.1 |
| Integration | Auth, roles, chat, predictions, AI retries and restart, push and quota tests passed on local fixtures |
| Simulator | Both writers passed storage, snapshot, replay and restart checks. Six sampled gaps ranged from 2.60 to 2.88 seconds |
| Browser | 9 Playwright cases passed. Four additional consecutive AI-selected mobile lines matched the live scores at 390 px |
| Local socket test | 1,050 deliveries, no loss, duplicates or reordering. 357 ms maximum |
| Cloud-backed localhost | Two overlapping 50-client runs, 1,000 live frames each. Zero missing lines or sequence errors. Mean gap 2,830 ms and maximum 2,846 ms. Estimated p95 latency 154 and 169 ms. Maximum estimates 188 and 176 ms |
| Native hosting entry point | Production routes, private file exclusion, readiness, socket delivery and matching snapshot passed on isolated data |

During a concurrent Docker dependency build, local timing checks exceeded the three-second and one-second targets and a browser fixture failed. The isolated reruns passed without loosening assertions. The Docker install timed out. The [free deployment](FREE_HOSTING.md) uses native Node instead. These short tests do not establish sustained capacity or hosted latency.

Supabase migration 202612250007_live_call was applied. Email signup was enabled in the provider settings. External email delivery is unverified and Google was disabled. GitHub upload, hosted Actions and public Render verification remain pending.
