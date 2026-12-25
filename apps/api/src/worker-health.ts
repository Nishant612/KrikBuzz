import pg from "pg";
import { createClient } from "redis";
if (!process.env.REDIS_URL || !process.env.DATABASE_URL)
  throw Error("Missing database or Redis URL");
const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL,
  connectionTimeoutMillis: 8000,
  statement_timeout: 2000,
});
const redis = createClient({
  url: process.env.REDIS_URL,
  socket: { reconnectStrategy: false, connectTimeout: 2000 },
});
redis.on("error", () => {});
try {
  await redis.connect();
  const sample = await pool.query(
    `SELECT 1 FROM "OperationalSample" WHERE id=$1 AND "updatedAt">now()-interval '35 seconds' AND data->>'running'='true'`,
    ["worker-" + process.env.INSTANCE_ID],
  );
  if (!sample.rowCount || (await redis.ping()) !== "PONG") process.exitCode = 1;
} catch {
  process.exitCode = 1;
} finally {
  if (redis.isOpen) redis.destroy();
  await pool.end();
}
