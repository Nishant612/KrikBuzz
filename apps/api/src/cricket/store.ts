import { liveCall, type Tone } from "../ai/live.js";
import { atomicWriter } from "./atomic.js";
import { stats } from "../operations.js";
import { lockOver, afterBall } from "../predictions/scoring.js";
import type { Pool, PoolClient } from "pg";
import { advance, initial, type Game, type Teams } from "./engine.js";

export async function roster(pool: Pool): Promise<Teams> {
  const { rows } =
    await pool.query(`SELECT t.id,t.name,json_agg(json_build_object('id',p.id,'name',p.name) ORDER BY p.slot) players
 FROM "Team" t JOIN "Player" p ON t.id=p."teamId" WHERE t.name IN ('Harbour Hawks','Valley Comets') AND p.slot IS NOT NULL GROUP BY t.id ORDER BY t.name`);
  if (rows.length !== 2 || rows.some((team) => team.players.length !== 11))
    throw Error("Incomplete roster");
  return rows as Teams;
}
async function persist(
  c: PoolClient,
  teams: Teams,
  seq: number,
  previous: Game,
  interval: number,
  tone?: Tone,
) {
  const { game, event: e } = advance(previous);
  const { cycle, innings, over } = e;
  const key = [cycle, innings],
    i = game.innings[innings - 1]!;
  const striker = teams[innings - 1]!.players[e.batter]!,
    bowler = teams[2 - innings]!.players[e.bowler + 6]!;
  const bat = i.batting[e.batter]!,
    bowl = i.bowling[e.bowler]!;
  if (seq === 1 || previous.result) {
    await c.query(
      'INSERT INTO "MatchCycle" ("matchId",number,"homeId","awayId") VALUES (\'demo\',$1,$2,$3)',
      [cycle, teams[0].id, teams[1].id],
    );
  }
  await c.query(
    `INSERT INTO "Innings" ("matchId",cycle,number,runs,wickets,"legalBalls") VALUES ('demo',$1,$2,$3,$4,$5)
 ON CONFLICT ("matchId",cycle,number) DO UPDATE SET runs=$3,wickets=$4,"legalBalls"=$5`,
    [...key, i.runs, i.wickets, i.legalBalls],
  );
  if (e.endInnings && innings === 1)
    await c.query(
      `INSERT INTO "Innings" ("matchId",cycle,number) VALUES ('demo',$1,2)`,
      [cycle],
    );
  const first = await lockOver(c, { matchId: "demo", cycle, innings, over });
  const ball = liveCall(
    {
      type: "ball",
      matchId: "demo",
      seq,
      ...e,
      batter: striker,
      bowler,
    },
    previous,
    tone,
  );
  await c.query(
    `INSERT INTO "Ball" ("matchId",seq,cycle,innings,"over",runs,legal,outcome) VALUES ('demo',$1,$2,$3,$4,$5,$6,$7)`,
    [seq, ...key, over, e.runs, e.legal, ball],
  );
  await c.query(
    `INSERT INTO "BattingStats" ("matchId",cycle,innings,"playerId",runs,balls,fours,sixes) VALUES ('demo',$1,$2,$3,$4,$5,$6,$7)
 ON CONFLICT ("matchId",cycle,innings,"playerId") DO UPDATE SET runs=$4,balls=$5,fours=$6,sixes=$7`,
    [...key, striker.id, bat.runs, bat.balls, bat.fours, bat.sixes],
  );
  await c.query(
    `INSERT INTO "BowlingStats" ("matchId",cycle,innings,"playerId",runs,balls,wickets) VALUES ('demo',$1,$2,$3,$4,$5,$6)
 ON CONFLICT ("matchId",cycle,innings,"playerId") DO UPDATE SET runs=$4,balls=$5,wickets=$6`,
    [...key, bowler.id, bowl.runs, bowl.balls, bowl.wickets],
  );
  try {
    await afterBall(c, e, first);
  } catch (error) {
    stats.settlementFailures++;
    throw error;
  }
  if (game.result)
    await c.query(
      `UPDATE "MatchCycle" SET result=$2,"finishedAt"=now() WHERE "matchId"='demo' AND number=$1`,
      [cycle, game.result],
    );
  await c.query(
    `UPDATE "Match" SET state=$1,"lastSeq"=$2,"nextTick"=now()+$3*interval '1 millisecond' WHERE id='demo'`,
    [game, seq, interval],
  );
  const events: Record<string, unknown>[] = [ball];
  if (previous.result)
    events.unshift({
      type: "match_reset",
      cycle,
      matchId: "demo",
      firstSeq: seq,
    });
  if (e.endInnings)
    events.push({
      type: "innings_complete",
      matchId: "demo",
      cycle,
      innings,
      ballSeq: seq,
    });
  for (const payload of events)
    await c.query('INSERT INTO "OutboxEvent"(id,payload) VALUES ($1,$2)', [
      "demo:" + seq + ":" + payload.type,
      payload,
    ]);
  return ball;
}

export async function tick(
  pool: Pool | PoolClient,
  teams: Teams,
  interval: number,
  seed = 20261223,
  tone?: Tone,
) {
  if (process.env.KB_ATOMIC_DELIVERY === "true")
    return (
      (await atomicWriter(tone)(pool, teams, interval, seed))?.ball ?? null
    );
  const c = "release" in pool ? pool : await pool.connect();
  try {
    await c.query("BEGIN");
    await c.query(
      "SET LOCAL statement_timeout='4s'; SET LOCAL idle_in_transaction_session_timeout='15s'",
    );
    const {
      rows: [row],
    } = await c.query(
      `SELECT state,"lastSeq","nextTick" IS NULL OR "nextTick"<=now() AS due FROM "Match" WHERE id='demo' FOR NO KEY UPDATE SKIP LOCKED`,
    );
    if (!row) {
      await c.query("ROLLBACK");
      return null;
    }
    const {
      rows: [request],
    } = await c.query(
      `SELECT r.id,u.role FROM "SimulationRequest" r JOIN "User" u ON u.id=r."adminId" WHERE r."matchId"='demo' AND r."processedAt" IS NULL ORDER BY r."createdAt",r.id LIMIT 1 FOR UPDATE OF r`,
    );
    if (request)
      await c.query(
        'UPDATE "SimulationRequest" SET "processedAt"=now() WHERE id=$1',
        [request.id],
      );
    const seq = Number(row.lastSeq) + 1;
    if (!Number.isSafeInteger(seq) || (!row.state && seq !== 1))
      throw Error("Invalid checkpoint");
    const ball =
      row.due || request?.role === "ADMIN"
        ? await persist(
            c,
            teams,
            seq,
            row.state ?? initial(seed),
            interval,
            tone,
          )
        : null;
    await c.query("COMMIT");
    return ball;
  } catch (error) {
    stats.transactionFailures++;
    await c.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    if (!("release" in pool)) c.release();
  }
}
