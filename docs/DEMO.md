# Reviewer walkthrough

Use two browser profiles on the same origin. Keep developer tools open on Network with preservation across reconnects. Never project credentials, tokens, push endpoints or request headers. Use disposable local accounts. Run fault injection only on loopback test fixtures.

1. Open the demo match twice. Inspect the /ws upgrade and the match identifier.
2. Compare the same ball seq, batter, runs and totals across windows.
3. Put only the second tab offline in browser developer tools. Check its status and note the last contiguous seq.
4. Wait at least four deliveries on the first tab.
5. Restore connectivity. Inspect since and ordered ball frames. Compare with GET /api/matches/demo/balls?since=N and verify convergence.
6. Sign in as a fan. Predict the next open over and note innings, target and runs bucket.
7. Replay the identical POST locally before the deadline. Expect 409. Use pnpm test:predictions for a reproducible simultaneous submission.
8. Try that over with another fan after the first delivery. Inspect rejection even when the delivery was illegal. See [prediction fixtures](PREDICTIONS.md).
9. At over completion compare settled points and standings across both tabs. Confirm a repeat settlement cannot add points in the fixture.
10. With verified Free moderation enabled, send “Great shot!” and observe both feeds. Default staging blocks unmoderated posts. For an entirely local demo run pnpm test:chat with its simulated provider.
11. Show the fixture's abusive verdict and HTTP 422. Verify the rejected text never appears in history.
12. Ask “Who is the top scorer?” in Ask the Match.
13. Compare the player and runs with the scorecard at the same sequence.
14. Ask about tomorrow's weather and show the unsupported-question response.
15. With inference disabled, watch new balls and labeled fallback commentary. Run pnpm test:ai for forced provider failure, retries and recovery.
16. Open [release evidence](release/) and compare live latency, replay and failover. Explain [capacity limits](CAPACITY.md).
17. Show Operations as admin, then return to the fan account. Reload offline after caching a scorecard, reconnect, try voice input and edit before submitting. Demonstrate opt-in alerts using [PWA checks](PWA.md).

For repeatable wickets, innings completion and settlement, use pnpm test:cricket, pnpm test:push, pnpm test:predictions and pnpm test:web from the configured development checkout. These exercise isolated fixtures without advancing the public game. No fixture endpoints should be exposed by the release.
