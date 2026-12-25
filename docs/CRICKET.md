# Phase 2 guide

## Watch a local game
From the repository root run these commands after the README setup.
```powershell
docker compose up -d --wait
pnpm db:migrate
pnpm build
pnpm start
```
The API starts the simulator automatically. In another PowerShell terminal run
```powershell
$base = 'http://localhost:4000/api/matches'
$match = (Invoke-RestMethod $base).matches[0]
$match | Select-Object id,cycle,lastSeq,result
$match.innings[-1] | Select-Object team,runs,wickets,overs,currentRunRate,target,requiredRunRate
$match.innings[-1].batting | Format-Table name,status,runs,balls,fours,sixes,strikeRate
$match.innings[-1].bowling | Format-Table name,current,overs,runs,wickets,economy
$cursor = $match.lastSeq
Start-Sleep -Seconds 8
(Invoke-RestMethod "$base/demo/balls?since=$cursor").balls | Format-Table seq,cycle,innings,over,play,legal,score,wickets
```
Keep the second terminal open. Stop the API with Ctrl+C and run pnpm start again. Repeat the last request using the original cursor. Expect the same prefix and new entries in ascending sequence order. No deliveries are invented during downtime.

For a dedicated process set SIMULATOR_ENABLED=false on the API and run pnpm simulator separately. The standalone command explicitly enables its own loop. Both modes use the [same PostgreSQL session election](SCALING.md). The leader also locks the match row and checks the next due time. SIMULATOR_SEED defaults to 20261223 and only initializes a new checkpoint. The interval accepts 100–3000 ms. The scheduler caps the due time at 2500 ms to allow for its 150 ms check and database overhead. Outages and stalls can exceed the target.

## Scoring conventions
Harbour Hawks bat first and Valley Comets chase. Each has 11 fictional players and five rotating bowlers, with a maximum of four overs per bowler. Each innings ends at ten wickets, 120 legal balls or a successful chase. Scores level at completion are tied. There is no super over. The next delivery starts the next match cycle. First innings completion instead opens the chase immediately.

- Numeric plays credit the batter. On a chase, running stops at the winning run. A boundary keeps its full value.
- W denotes bowled. Wd and Nb are single penalty runs without bat contact or running. They count against the bowler and advance neither legal balls nor batter balls in this simplified model. A no-ball grants a free hit, which survives further illegal deliveries. No run-outs or other dismissals are simulated.
- B and Lb represent one bye and one leg bye. They use a legal delivery, swap strike and are excluded from bowler runs. Odd runs and over completion each swap strike. A wicket brings in the next batter if play continues.
- Overs use completed groups of six plus the remaining balls. At 1.1 overs, 14 runs yield 14 × 6 / 7 = 12 runs per over. Undefined rates are null. The scorecard retains the last 12 plays per innings.

## Persistence and recovery
The pure engine takes a snapshot and advances a 32-bit seeded generator once per delivery. Fixture plays can be supplied directly in unit tests. The seed is never returned by the HTTP scorecard. SQL uses parameterized pg queries for explicit PostgreSQL locks. Prisma manages migrations and the auth client.

The elected writer checks the schedule, takes the demo row FOR UPDATE SKIP LOCKED, then rechecks the deadline and pending commands inside the transaction. One pending command is consumed per tick. Its owner must still be ADMIN to accelerate a delivery. Revoked requests are marked processed without accelerating play. The over upsert locks the row even for an opening wide. The same transaction stores the delivery, player totals, innings, cycle result, checkpoint, next deadline and outbox. A failure rolls everything back, including the sequence and request consumption.

The completed result stays visible until the next delivery. Cycle numbers change independently of the public sequence. The outbox stores ball events plus cycle resets and internal innings completion work. Publication and WebSocket replay are implemented in Phase 3. See WEBSOCKETS.md. Prediction submission and settlement are implemented. See PREDICTIONS.md.

Run pnpm check then pnpm test:cricket. The latter requires local PostgreSQL with permission to create a disposable database. It applies versioned migrations in a uniquely named database and removes that database in cleanup. No production database is supported by the test.



