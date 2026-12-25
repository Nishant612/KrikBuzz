import type { Pool } from "pg";

// One statement commits the approved message and its public event together.
// Serialize ID allocation per match so a cursor cannot skip a slower insert.
export async function save(
  pool: Pool,
  match: string,
  user: { id: string; name: string },
  text: string,
) {
  const { rows } = await pool.query(
    `WITH gate AS MATERIALIZED (
 SELECT pg_advisory_xact_lock(hashtextextended($1::text, 51))
 ), inserted AS (
 INSERT INTO "ChatMessage" ("matchId","userId",text,"createdAt")
 SELECT $1,$2,$3,clock_timestamp() FROM gate
 RETURNING id,"createdAt"
 )
 INSERT INTO "OutboxEvent"(id,payload)
 SELECT 'chat:'||id,jsonb_build_object('type','chat','matchId',$1::text,'id',id::text,'name',$4::text,'text',$3::text,'createdAt',"createdAt")
 FROM inserted RETURNING payload`,
    [match, user.id, text, user.name],
  );
  return rows[0].payload;
}

export async function history(
  pool: Pool,
  match: string,
  before: string | null,
) {
  const { rows } = await pool.query(
    `SELECT m.id::text AS id, m."matchId",u.name,m.text,m."createdAt"
 FROM "ChatMessage" m JOIN "User" u ON m."userId"=u.id
 WHERE m."matchId"=$1 AND ($2::bigint IS NULL OR m.id<$2) ORDER BY m.id DESC LIMIT 51`,
    [match, before],
  );
  const messages = rows.slice(0, 50).reverse();
  return { messages, nextBefore: rows.length > 50 ? messages[0].id : null };
}
