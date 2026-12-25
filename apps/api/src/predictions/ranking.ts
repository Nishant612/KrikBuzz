import type { PoolClient } from "pg";
const order = 's.points DESC,s.correct DESC,s.attempts,s."userId"';
const fields = `s."userId",u.name,s.points AS "totalPoints",s.correct AS "correctPredictions",s.attempts,
 round(100.0*s.correct/s.attempts,2)::float AS accuracy`;
export async function top(
  c: PoolClient,
  id: string,
  cycle: number,
  limit: number,
) {
  const { rows } = await c.query(
    `SELECT ${fields},(row_number() OVER (ORDER BY ${order}))::int AS rank
 FROM "Standing" s JOIN "User" u ON u.id=s."userId"
 WHERE s."matchId"=$1 AND s.cycle=$2 ORDER BY ${order} LIMIT $3`,
    [id, cycle, limit],
  );
  return rows;
}
export async function viewer(
  c: PoolClient,
  id: string,
  cycle: number,
  user: string,
) {
  const { rows } = await c.query(
    `SELECT ${fields},(1+(SELECT count(*) FROM "Standing" a WHERE a."matchId"=$1 AND a.cycle=$2
 AND (-a.points,-a.correct,a.attempts,a."userId")<(-s.points,-s.correct,s.attempts,s."userId")))::int rank
 FROM "Standing" s JOIN "User" u ON u.id=s."userId" WHERE s."matchId"=$1 AND s.cycle=$2 AND s."userId"=$3`,
    [id, cycle, user],
  );
  return rows[0] ?? null;
}
