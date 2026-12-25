import { compose } from "./script.js";
import type { Pool } from "pg";
import { facts, fallbackIndex, lines, type Delivery } from "./phrases.js";
import { choices, NoQuota, type Generate } from "./provider.js";

export type Work =
  | { kind: "commentary"; seqs: number[] }
  | { kind: "summary"; id: string; cycle: number; innings: number };
export async function discover(
  pool: Pool,
  kind: Work["kind"],
): Promise<Work | null> {
  if (kind === "summary") {
    const {
      rows: [row],
    } = await pool.query(
      `SELECT id,payload FROM "OutboxEvent" WHERE "publishedAt" IS NULL AND payload->>'type'='innings_complete' AND payload->>'matchId'='demo' ORDER BY "createdAt" LIMIT 1`,
    );
    return row
      ? {
          kind,
          id: row.id,
          cycle: row.payload.cycle,
          innings: row.payload.innings,
        }
      : null;
  }
  const { rows } = await pool.query(
    `SELECT seq FROM "Ball" WHERE "matchId"='demo' AND commentary IS NULL ORDER BY seq LIMIT 12`,
  );
  return rows.length
    ? { kind, seqs: rows.map((row) => Number(row.seq)) }
    : null;
}
export async function processWork(
  pool: Pool,
  work: Work,
  generate: Generate,
  lastAttempt = false,
) {
  if (work.kind === "commentary") {
    const { rows } = await pool.query(
      `SELECT b.outcome, opening.runs + 1 AS target, prev.outcome->'play' AS previous
 FROM "Ball" b
 LEFT JOIN "Innings" opening ON b.innings=2 AND opening."matchId"=b."matchId" AND opening.cycle=b.cycle AND opening.number=1
 LEFT JOIN "Ball" prev ON prev."matchId"=b."matchId" AND prev.seq=b.seq-1 AND prev.cycle=b.cycle AND prev.innings=b.innings
 WHERE b."matchId"='demo' AND b.seq=ANY($1::bigint[]) AND b.commentary IS NULL ORDER BY b.seq`,
      [work.seqs],
    );
    if (!rows.length) return;
    const balls: Delivery[] = rows.map((r) => ({
      ...r.outcome,
      target: r.target,
      previous: r.previous,
    }));
    const options = balls.map(lines);
    let selected: string[] | undefined;
    try {
      const result = await generate("commentary", options, balls);
      if (result && typeof result === "object" && "lines" in result) {
        selected = compose(balls, result.lines);
      } else {
        const indices = choices(result, balls.length, 2);
        selected = options.map((o, i) => o[indices[i]!]!);
      }
    } catch (e) {
      if (!(e instanceof NoQuota) && !lastAttempt)
        throw Error("Commentary retry");
    }
    const source = selected ? "ai" : "fallback";
    const entries = balls.map((b, k) => ({
      seq: b.seq,
      line: selected?.[k] ?? options[k]![fallbackIndex(b)],
    }));
    await pool.query(
      `WITH changed AS (UPDATE "Ball" b SET commentary=i.line,"commentarySource"=$2
 FROM jsonb_to_recordset($1::jsonb) AS i(seq bigint,line text) WHERE b."matchId"='demo' AND b.seq=i.seq AND b.commentary IS NULL
 RETURNING b.seq,b.commentary)
 INSERT INTO "OutboxEvent"(id,payload) SELECT 'demo:'||seq||':commentary',jsonb_build_object('matchId','demo','type','commentary','ballSeq',seq,'text',commentary,'source',$2::text) FROM changed`,
      [JSON.stringify(entries), source],
    );
    return source;
  }
  const { id, cycle, innings } = work;
  const { rows } = await pool.query(
    `SELECT outcome FROM "Ball" WHERE "matchId"='demo' AND cycle=$1 AND innings=$2
 AND EXISTS (SELECT 1 FROM "OutboxEvent" WHERE id=$3 AND "publishedAt" IS NULL) ORDER BY seq`,
    [cycle, innings, id],
  );
  if (!rows.length) return;
  const { score, options } = facts(rows.map((r) => r.outcome));
  let selection = [0, 1],
    source = "fallback";
  try {
    const indexes = choices(
      await generate("summary", options),
      2,
      options.length - 1,
    );
    if (indexes[0] === indexes[1]) throw Error();
    selection = indexes;
    source = "ai";
  } catch (e) {
    if (!(e instanceof NoQuota) && !lastAttempt) throw Error("Summary retry");
  }
  const highlights = [score, ...selection.map((i) => options[i]!)];
  await pool.query(
    `WITH claimed AS (UPDATE "OutboxEvent" SET "publishedAt"=now() WHERE id=$1 AND "publishedAt" IS NULL RETURNING id),
 saved AS (INSERT INTO "InningsSummary" ("matchId",cycle,innings,highlights,source)
 SELECT 'demo',$2::int,$3::int,$4::text[],$5::text FROM claimed ON CONFLICT DO NOTHING RETURNING *)
 INSERT INTO "OutboxEvent"(id,payload) SELECT 'summary:'||cycle||':'||innings,
 jsonb_build_object('matchId','demo','type','innings_summary','cycle',cycle,'innings',innings,'highlights',highlights,'source',source) FROM saved`,
    [id, cycle, innings, highlights, source],
  );
  return source;
}
