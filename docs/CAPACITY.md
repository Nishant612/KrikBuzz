# Capacity at 100,000 concurrent fans

This is a sizing exercise. The local tests stop at 200 clients and exclude Internet transit, TLS and full browser work.

## What breaks first?

The connection guard or host file descriptor limit can reject upgrades first. Even if raised, inspect repeated reads and burst egress before adding simulator capacity. A shared match has one writer regardless of audience size.

|Assumption|Consequence|
|---|---|
|100,000 sockets, 1,000 bytes per delivery every 3 s|33,333 messages/s on average, 33.3 MB/s or 267 Mbps before framing, TLS, retries and other events|
|All recipients in 200 ms|100 MB per burst, 4 Gbps during that window. A 1 Gbps link needs at least 800 ms|
|64 KiB assumed resident cost per connection|6.1 GiB before application data. An extra 256 KiB queued on each adds 24.4 GiB|
|Two HTTP reads per viewer per delivery|66,667 requests/s average. Refetching match state and history together can dominate SQL and JSON costs|
|20% reconnect over 5 seconds, each missing 30 balls|4,000 upgrades/s and 120,000 historical events/s. Independent pages repeat the same reads|
|10% predict in the final second|10,000 requests compete for database connections and the match lock|
|1% send one chat per minute|16.7 moderation requests/s. Free inference can saturate long before this|

## Controls and next experiments

Today each gateway fans out to local match subscribers, bounds socket queues, reads ordered pages and uses Redis as a wake-up signal. Worker processing keeps commentary off the scoring path. Shared Redis limits abuse. Settlement updates stored points. Losing Pub/Sub adds recovery latency. Slow sockets must reconnect. A single VM still shares CPU, memory, disk and failure domains.

Next, load full browsers and instrument upgrade rejects, event-loop lag, queued bytes, pool wait, lock duration, Redis output buffers, provider throttles and end-to-end percentiles. Serve versioned public snapshots from a shared cache, update clients from events and coalesce invalidation. Cache serialized pages by match and sequence. Never cache private predictions or admin data publicly. Batch leaderboard changes and distribute only changed positions. Shed optional chat before delaying scores.

Partition gateways by region and match with multiple shards for hot matches. Reserve balancer descriptors, tune idle timeouts, jitter reconnects and drain hosts. At an assumed 5,000 tested sockets per gateway, 20 would carry steady load and 25 would leave 20% spare capacity. Validate this assumption first. Use regional relays over durable partitioned streams with sequence checks and bounded retention, retaining PostgreSQL for authoritative repair. Keep one fenced writer region per match. Moving prediction admission away from its row lock requires an equally ordered cutoff and new race tests.
