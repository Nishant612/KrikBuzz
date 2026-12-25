import { liveCall, type Tone } from "../ai/live.js";
import type { Pool, PoolClient } from "pg";
import { advance, initial, type Game, type Teams } from "./engine.js";
import { buckets, pointsFor } from "../predictions/scoring.js";
const scores = Object.fromEntries(
  buckets.map((actual) => [
    actual,
    Object.fromEntries(
      buckets.map((choice) => [choice, pointsFor(choice, actual)]),
    ),
  ]),
);
type State = { lastSeq: number; state: Game };
// Only the simulator retains this hint. The database still checks the sequence,
// due time, admin request and prediction cutoff under a row lock on every write.
export function atomicWriter(tone?: Tone) {
  let hint: State | undefined;
  return async (
    db: Pool | PoolClient,
    teams: Teams,
    interval: number,
    seed: number,
  ) => {
    if (!hint) {
      const {
        rows: [row],
      } = await db.query('SELECT "lastSeq", state FROM "Match" WHERE id=$1', [
        "demo",
      ]);
      if (!row || (!row.state && Number(row.lastSeq) !== 0))
        throw Error("Missing checkpoint");
      hint = {
        lastSeq: Number(row.lastSeq),
        state: row.state ?? initial(seed),
      };
    }
    const seq = hint.lastSeq + 1;
    if (!Number.isSafeInteger(seq)) throw Error("Invalid delivery");
    const previous = hint.state;
    const { game, event: e } = advance(previous);
    const i = game.innings[e.innings - 1]!;
    const ball = liveCall(
      {
        type: "ball",
        matchId: "demo",
        seq,
        ...e,
        batter: teams[e.innings - 1]!.players[e.batter]!,
        bowler: teams[2 - e.innings]!.players[e.bowler + 6]!,
      },
      previous,
      tone,
    );
    const reset = previous.result
      ? { type: "match_reset", matchId: "demo", cycle: e.cycle, firstSeq: seq }
      : undefined;
    const payload = {
      ball,
      game,
      reset,
      interval,
      start: seq === 1 || !!previous.result,
      home: teams[0].id,
      away: teams[1].id,
      bat: i.batting[e.batter],
      bowl: i.bowling[e.bowler],
      scores,
    };
    try {
      const {
        rows: [row],
      } = await db.query(
        "SELECT public.kb_commit_delivery($1::jsonb) AS status",
        [payload],
      );
      if (row.status === "stale") hint = undefined;
      if (row.status !== "committed") return null;
      hint = { lastSeq: seq, state: game };
      return { ball, reset };
    } catch (error) {
      hint = undefined;
      throw error;
    }
  };
}
export type Committed = NonNullable<
  Awaited<ReturnType<ReturnType<typeof atomicWriter>>>
>;
