import type { Pool, PoolClient } from "pg";
import type { z } from "zod";
import type { prediction } from "@krikbuzz/shared";
import { top, viewer } from "./ranking.js";

export const windowSql = `SELECT cycle,innings,number AS "over" FROM "Over" WHERE "matchId"=$1 AND "lockedAt" IS NULL AND "voidedAt" IS NULL`;
async function transaction<T>(
  pool: Pool,
  readOnly: boolean,
  run: (c: PoolClient) => Promise<T>,
) {
  const c = await pool.connect();
  let discard = false;
  try {
    await c.query(
      readOnly ? "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY" : "BEGIN",
    );
    const result = await run(c);
    await c.query("COMMIT");
    return result;
  } catch (error) {
    await c.query("ROLLBACK").catch(() => {
      discard = true;
    });
    throw error;
  } finally {
    c.release(discard);
  }
}

export function submit(
  pool: Pool,
  id: string,
  user: string,
  input: z.infer<typeof prediction>,
) {
  return transaction(pool, false, async (c) => {
    // Readers share locks with other submissions but exclude the simulator's writes.
    const {
      rows: [match],
    } = await c.query(
      `SELECT (state->>'cycle')::int cycle FROM "Match" WHERE id=$1 FOR SHARE`,
      [id],
    );
    if (!match) return { status: 404, body: { error: "Match not found" } };
    const cycle = match.cycle;
    if (input.cycle !== undefined && input.cycle !== cycle)
      return { status: 409, body: { error: "Stale match cycle" } };
    const {
      rows: [window],
    } = await c.query(windowSql + " FOR SHARE", [id]);
    if (
      !window ||
      window.cycle !== cycle ||
      window.innings !== input.innings ||
      window.over !== input.over
    )
      return { status: 409, body: { error: "Prediction window closed" } };
    const inserted = await c.query(
      `INSERT INTO "Prediction" ("matchId",cycle,innings,"over","userId",bucket)
 VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING`,
      [id, cycle, input.innings, input.over, user, input.bucket],
    );
    if (!inserted.rowCount)
      return { status: 409, body: { error: "Already predicted" } };
    return {
      status: 201,
      body: {
        prediction: {
          matchId: id,
          ...window,
          bucket: input.bucket,
          points: null,
        },
      },
    };
  });
}
export function readBoard(pool: Pool, id: string, user?: string) {
  return transaction(pool, true, async (c) => {
    const {
      rows: [match],
    } = await c.query(
      `SELECT coalesce((state->>'cycle')::int,1) cycle FROM "Match" WHERE id=$1`,
      [id],
    );
    if (!match) return null;
    const { cycle } = match;
    const leaderboard = await top(c, id, cycle, 50);
    const me = user
      ? (leaderboard.find((row) => row.userId === user) ??
        (await viewer(c, id, cycle, user)))
      : null;
    const {
      rows: [window],
    } = await c.query(windowSql, [id]);
    const predictions = user
      ? (
          await c.query(
            `SELECT p.innings,p."over",p.bucket,p.points,o."finalRuns" AS runs,
 CASE WHEN o."voidedAt" IS NOT NULL THEN 'void' WHEN p.points IS NOT NULL THEN 'settled' WHEN o."lockedAt" IS NULL THEN 'open' ELSE 'locked' END status
 FROM "Prediction" p JOIN "Over" o ON (o."matchId",o.cycle,o.innings,o.number)=(p."matchId",p.cycle,p.innings,p."over")
 WHERE p."matchId"=$1 AND p.cycle=$2 AND p."userId"=$3 ORDER BY p.innings,p."over"`,
            [id, cycle, user],
          )
        ).rows
      : [];
    return {
      cycle,
      leaderboard,
      me,
      predictionWindow: window ?? null,
      predictions,
    };
  });
}
