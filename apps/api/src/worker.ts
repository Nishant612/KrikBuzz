import { heartbeat } from "./operations.js";
import { startPush } from "./push.js";
import pg from "pg";
import { pino } from "pino";
import { parseConfig } from "./config.js";
import { provider } from "./ai/provider.js";
import { startQueue } from "./ai/queue.js";
const config = parseConfig(process.env),
  log = pino({ level: config.LOG_LEVEL });
const pool = new pg.Pool({
  connectionString: config.DATABASE_URL,
  max: 4,
  connectionTimeoutMillis: 8000,
  statement_timeout: 5000,
});
pool.on("error", () => log.warn("Worker database unavailable"));
const ai = provider(config, log);
const push = startPush(pool, config, log);
const jobs = startQueue(pool, config, ai.generate, log);
const stopMetrics = heartbeat(pool, "worker", log, () => ({
  running: jobs.worker.isRunning(),
}));
async function shutdown() {
  stopMetrics();
  const deadline = setTimeout(() => process.exit(1), 15000).unref();
  await Promise.all([jobs.close(), push.close()]);
  ai.close();
  await pool.end();
  clearTimeout(deadline);
}
process.once("SIGTERM", shutdown);
process.once("SIGINT", shutdown);
