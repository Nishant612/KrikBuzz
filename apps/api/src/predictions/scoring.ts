import type { PoolClient } from "pg";
import type { advance } from "../cricket/engine.js";
import { top } from "./ranking.js";

export const buckets = ["0-5", "6-10", "11+"] as const;
export type Bucket = (typeof buckets)[number];
export function bucketFor(runs: number): Bucket {
  if (!Number.isSafeInteger(runs) || runs < 0) throw Error("Invalid total");
  return runs <= 5 ? "0-5" : runs <= 10 ? "6-10" : "11+";
}
export function pointsFor(choice: Bucket, actual: Bucket) {
  const distance = Math.abs(buckets.indexOf(choice) - buckets.indexOf(actual));
  return distance === 0 ? 10 : distance === 1 ? 3 : 0;
}
export type WindowKey = {
  matchId: string;
  cycle: number;
  innings: number;
  over: number;
};
async function emit(
  c: PoolClient,
  key: WindowKey,
  type: string,
  extra: Record<string, unknown> = {},
) {
  const { matchId, cycle, innings, over } = key;
  await c.query('INSERT INTO "OutboxEvent"(id,payload) VALUES ($1,$2)', [
    [matchId, cycle, innings, over, type].join(":"),
    { ...key, type, ...extra },
  ]);
}

// Called under the match lock after the final delivery is persisted.
// The guarded update is also the settlement claim for concurrent retries.
export async function settle(c: PoolClient, key: WindowKey) {
  const { matchId, cycle, innings, over } = key;
  const args = [matchId, cycle, innings, over];
  const {
    rows: [claim],
  } = await c.query(
    `UPDATE "Over" SET "settledAt"=now(),
 "finalRuns"=(SELECT sum(runs) FROM "Ball" WHERE "matchId"=$1 AND cycle=$2 AND innings=$3 AND "over"=$4)
 WHERE "matchId"=$1 AND cycle=$2 AND innings=$3 AND number=$4 AND "lockedAt" IS NOT NULL AND "settledAt" IS NULL
 AND EXISTS(SELECT 1 FROM "Ball" WHERE "matchId"=$1 AND cycle=$2 AND innings=$3 AND "over"=$4
 AND ((outcome->>'endOver')::boolean OR (outcome->>'endInnings')::boolean))
 RETURNING "finalRuns"`,
    args,
  );
  if (!claim) return false;
  const actual = bucketFor(claim.finalRuns);
  const scores = Object.fromEntries(
    buckets.map((b) => [b, pointsFor(b, actual)]),
  );
  const changed = await c.query(
    `WITH scored AS (
 UPDATE "Prediction" SET points=($5::jsonb->>bucket)::int
 WHERE "matchId"=$1 AND cycle=$2 AND innings=$3 AND "over"=$4 AND points IS NULL
 RETURNING "userId",points)
 INSERT INTO "Standing" ("matchId",cycle,"userId",points,correct,attempts)
 SELECT $1,$2,"userId",points,(points=10)::int,1 FROM scored ORDER BY "userId"
 ON CONFLICT ("matchId",cycle,"userId") DO UPDATE SET points="Standing".points+excluded.points,
 correct="Standing".correct+excluded.correct,attempts="Standing".attempts+1`,
    [...args, scores],
  );
  if (changed.rowCount)
    await emit(c, key, "leaderboard_update", {
      top: await top(c, matchId, cycle, 10),
      runs: claim.finalRuns,
      bucket: actual,
    });
  return true;
}

async function open(c: PoolClient, key: WindowKey) {
  const { matchId, cycle, innings, over } = key;
  const inserted = await c.query(
    `INSERT INTO "Over" ("matchId",cycle,innings,number) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING`,
    [matchId, cycle, innings, over],
  );
  if (inserted.rowCount) await emit(c, key, "prediction_open");
}

export async function lockOver(c: PoolClient, key: WindowKey) {
  const { matchId, cycle, innings, over } = key;
  const locked = await c.query(
    `INSERT INTO "Over" ("matchId",cycle,innings,number,"lockedAt") VALUES ($1,$2,$3,$4,clock_timestamp())
 ON CONFLICT ("matchId",cycle,innings,number) DO UPDATE SET "lockedAt"=clock_timestamp() WHERE "Over"."lockedAt" IS NULL`,
    [matchId, cycle, innings, over],
  );
  if (locked.rowCount) await emit(c, key, "prediction_locked");
  return !!locked.rowCount;
}

export async function afterBall(
  c: PoolClient,
  e: ReturnType<typeof advance>["event"],
  first: boolean,
) {
  const { cycle, innings, over } = e;
  const key = { matchId: "demo", cycle, innings, over };
  if (e.endOver || e.endInnings) await settle(c, key);
  if (e.endInnings) {
    const cancelled = await c.query(
      `UPDATE "Over" SET "voidedAt"=now() WHERE "matchId"=$1 AND cycle=$2 AND innings=$3 AND "lockedAt" IS NULL AND "voidedAt" IS NULL RETURNING number`,
      [key.matchId, cycle, innings],
    );
    for (const row of cancelled.rows)
      await emit(c, { ...key, over: row.number }, "prediction_locked", {
        voided: true,
      });
    if (innings === 1) await open(c, { ...key, innings: 2, over: 1 });
  } else if (first && over < 20) await open(c, { ...key, over: over + 1 });
}
