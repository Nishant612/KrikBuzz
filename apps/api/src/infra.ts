import { randomUUID } from "node:crypto";
import { chatWindow } from "./chat/window.js";
import pg from "pg";
import { createClient } from "redis";
import type { Config } from "./config.js";

export function infrastructure(config: Config) {
  const pool = new pg.Pool({
    connectionString: config.DATABASE_URL,
    max: 3,
    connectionTimeoutMillis: 8000,
    query_timeout: 9000,
  });
  const redis = createClient({
    url: config.REDIS_URL,
    socket: { connectTimeout: 2000, reconnectStrategy: false },
    disableOfflineQueue: true,
  });
  // Failed probes report unavailable without exposing connection details.
  redis.on("error", () => {
    failed = true;
  });
  pool.on("error", () => {
    failed = true;
  });
  let failed = false;
  let pending: Promise<boolean> | undefined;
  let connecting: Promise<unknown> | undefined;
  async function connect() {
    if (connecting) await connecting;
    else if (!redis.isOpen)
      await (connecting = redis.connect().finally(() => {
        connecting = undefined;
      }));
  }
  async function probe() {
    failed = false;
    const timer = AbortSignal.timeout(3000);
    try {
      await connect();
      const [result, pong] = await Promise.all([
        pool.query("SELECT 1 AS ok"),
        redis.withCommandOptions({ abortSignal: timer }).ping(),
      ]);
      return !failed && result.rows[0].ok === 1 && pong === "PONG";
    } catch {
      return false;
    }
  }
  return {
    async chatLimit(id: string) {
      await connect();
      const result = await redis
        .withCommandOptions({ abortSignal: AbortSignal.timeout(2000) })
        .eval(chatWindow, {
          keys: ["krikbuzz:chat:" + id],
          arguments: [randomUUID()],
        });
      if (typeof result !== "number") throw Error("Invalid rate result");
      return result;
    },
    async limit(ip: string) {
      await connect();
      const ttl = await redis
        .withCommandOptions({ abortSignal: AbortSignal.timeout(2000) })
        .eval(
          "local n=redis.call('INCR',KEYS[1]); if n==1 then redis.call('EXPIRE',KEYS[1],60) end; if n>20 then return math.max(1,redis.call('TTL',KEYS[1])) end; return 0",
          { keys: ["krikbuzz:auth:" + ip] },
        );
      return Number(ttl);
    },
    ready: () =>
      (pending ??= probe().finally(() => {
        pending = undefined;
      })),
    async close() {
      if (redis.isOpen) redis.destroy();
      await pool.end();
    },
  };
}
