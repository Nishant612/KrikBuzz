# Phase 1 database
Prisma 7 reads prisma/schema.prisma. Review the versioned SQL under prisma/migrations as well. Prisma cannot express all the CHECK constraints or the partial unique index. Deploy with pnpm db:migrate using DIRECT_URL. Runtime and seeding use DATABASE_URL through PrismaPg. Use future forward migrations for changes. Keep the existing volume and migration history.

User UUIDs identify principals. Lowercase trimmed email has a unique index, so racing signups cannot both succeed. Role defaults to FAN. Only the dedicated seed creates ADMIN. The hash prefix constraint catches accidental plaintext inserts. Argon2 verification checks the full digest. SimulationRequest links a caller to a match with creation and processing times. The initial migration inserts only the demo match identity.

Match.lastSeq and Ball(matchId,seq) span cycles. MatchCycle permits one unfinished cycle per match. Team owns players. Innings and Over use composite keys to prevent cross-cycle references. BattingStats and BowlingStats are unique per player per innings. Ball retains delivery details plus legal status and runs. Checks bound scores, wickets and overs. Prediction uses one user per over key and limits buckets and points. Null points mean unsettled. Additional indexes cover replay, settlement, rankings and chat history.
InningsSummary stores three highlights. PushSubscription has a unique endpoint. OutboxEvent has a caller-supplied deduplication key and publication index. These are schema foundations only. Transactional scoring, sequence allocation, delivery ordering, prediction settlement and worker processing belong to later phases.

## Inspect locally
From the project root run the following in PowerShell. The container shell expands its own variables.
```powershell
docker compose exec postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB"'
```
Inside psql run
```sql
\dt
\d "User"
SELECT role, count(*), bool_and("passwordHash" LIKE '$argon2id$%') AS argon2id FROM "User" GROUP BY role;
SELECT "matchId", "createdAt", "processedAt" FROM "SimulationRequest" ORDER BY "createdAt" DESC LIMIT 5;
\q
```
Use docker compose exec redis redis-cli ping to verify Redis. Avoid printing connection strings or Docker environment dumps.

## Simulator migration
202612230002_simulator adds the Match.state JSON checkpoint and nextTick deadline, MatchCycle.result, and Player.slot unique within each team. The checkpoint captures both scorecards, players on strike, free-hit state, current seed and recent plays. Match.lastSeq is the public cursor. Normalized tables and outbox update in the same transaction. The migration seeds two fixed ordered XIs.

## Relay migration
202612230003_relay adds leaseId and leaseUntil to OutboxEvent and a partial index for pending ball and reset rows. Claims expire after five seconds. Keep reset rows for historical replay. The Ball primary key serves ordered cursor reads.

## Predictions migration
202612230004_predictions preserves the composite Prediction key and adds Over.finalRuns, Over.voidedAt, one open window per match via a partial unique index, and indexed Standing rows keyed by match, cycle and user. It closes historical completed overs and opens the next eligible window for an existing live cycle. See [settlement semantics](PREDICTIONS.md).

## Chat
Phase 5 reuses ChatMessage, its match and ID index, and OutboxEvent. One statement serializes ID allocation per match and commits both rows after approval. Blocked content is never inserted. See CHAT.md.

## Phase 6

Migration 202612240001_ai adds commentary and recap provenance and pending-work indexes. Null commentary means pending. Conditional writes prevent duplicate publication. See [worker recovery](AI.md).

## Wicket alerts

Migration 202612250001_push adds a nonnegative afterSeq cursor to PushSubscription. PushJob references its owner endpoint with cascading deletion and the committed Ball through matchId and seq. A composite primary key deduplicates fan-out. The attempts check bounds retries. nextTry is both a due date and claim lease, while finishedAt marks terminal handling. A partial index on recent wickets supports reconstruction from committed outcomes. See [PWA.md](PWA.md).

## Operational samples

Migration 202612250002_operations adds OperationalSample. Each instance upserts one timestamped JSON sample by role and instance identifier. The admin query reads the past day. This data is observational and plays no part in writer election or sequence allocation.
