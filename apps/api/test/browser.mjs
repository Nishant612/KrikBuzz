import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { once } from "node:events";
import { setTimeout as wait } from "node:timers/promises";
import pg from "pg";

import { pino } from "pino";
import { parseConfig } from "../dist/config.js";
import { infrastructure } from "../dist/infra.js";
import { createApp } from "../dist/app.js";
import { gateway } from "../dist/websocket/hub.js";
import { simulator } from "../dist/cricket/runtime.js";
import { roster, tick } from "../dist/cricket/store.js";
import { attachAI } from "../dist/ai/routes.js";
import { intent } from "../dist/ai/ask.js";
import { startQueue } from "../dist/ai/queue.js";

import { NoQuota } from "../dist/ai/provider.js";
const cfg = parseConfig(process.env);
const url = new URL(cfg.DIRECT_URL);
assert.equal(url.hostname, "127.0.0.1");
assert.equal(new URL(cfg.REDIS_URL).hostname, "127.0.0.1");
const root = new pg.Pool({ connectionString: url.href });
const name = "web_test_" + randomUUID().replaceAll("-", "");
await root.query("CREATE DATABASE " + name);
url.pathname = "/" + name;
const config = {
  ...cfg,
  DATABASE_URL: url.href,
  DIRECT_URL: url.href,
  GROQ_FREE_ENABLED: false,
  SIMULATOR_ENABLED: false,
};
const log = pino({ level: "silent" }),
  infra = infrastructure(config),
  game = simulator(config, log),
  pool = game.pool;

import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { database } from "../dist/db.js";
import { accounts } from "../dist/auth/service.js";
import { routes } from "../dist/auth/routes.js";
import { attachPush } from "../dist/push.js";
import { generateVAPIDKeys } from "web-push";
import { attachChat } from "../dist/chat/routes.js";
import { attachPredictions } from "../dist/predictions/routes.js";
const db = database(url.href);
let server, hub, queue;
try {
  for (const d of readdirSync("prisma/migrations", { withFileTypes: true })
    .filter((x) => x.isDirectory())
    .map((x) => x.name)
    .sort())
    await pool.query(
      readFileSync("prisma/migrations/" + d + "/migration.sql", "utf8"),
    );
  const teams = await roster(pool);
  const deliver = () => tick(pool, teams, 0);
  for (let i = 0; i < 24; i++) await deliver();
  const auth = accounts(db, config);
  const generate = async (kind, data) => {
    if (kind === "ask") return { intent: intent(data.question) };
    throw new NoQuota();
  };
  attachPush(game.router, pool, auth, {
    ...config,
    VAPID_PUBLIC_KEY: generateVAPIDKeys().publicKey,
  });
  attachAI(game.router, pool, generate, (ip) => infra.limit(name + "ask" + ip));
  attachPredictions(game.router, pool, auth);
  attachChat(
    game.router,
    pool,
    auth,
    infra.chatLimit,
    async (text) => ({
      allowed: text !== "blocked test",
      category: text === "blocked test" ? "abuse" : "safe",
      reason: "local fixture",
    }),
    log,
  );
  const control = randomUUID();
  game.router.post("/api/test/" + control + "/:action", async (req, res) => {
    let b = await deliver();
    if (req.params.action === "settle") {
      const over = b.over;
      while (b.over < over + 1 || !b.endOver) b = await deliver();
    }
    if (req.params.action === "finish")
      while (!b.endInnings) b = await deliver();
    res.json(b);
  });
  server = createApp(
    log,
    infra.ready,
    routes(auth, (ip) => infra.limit(name + ip)).use(game.router),
  ).listen(0, "127.0.0.1");
  await once(server, "listening");
  hub = gateway(server, config, log);
  queue = startQueue(pool, config, generate, log);
  const require = createRequire(
    new URL("../../web/package.json", import.meta.url),
  );
  const env = {
    ...process.env,
    KB_PROXY_PORT: String(server.address().port),
    KB_CONTROL: control,
  };
  for (const key of Object.keys(env))
    if (
      /VAPID|SECRET|PASSWORD|TOKEN|API_KEY|DATABASE_URL|DIRECT_URL|REDIS_URL/i.test(
        key,
      )
    )
      delete env[key];
  const child = spawn(
    process.execPath,
    [require.resolve("@playwright/test/cli"), "test"],
    { cwd: "apps/web", env, stdio: "inherit" },
  );
  const [code] = await once(child, "exit");
  process.exitCode = code ?? 1;
} finally {
  await queue?.close();
  await hub?.close();
  server?.close();
  server?.closeAllConnections();
  await Promise.all([game.close(), infra.close(), db.$disconnect()]);
  for (let i = 0; i < 50; i++) {
    const result = await root.query(
      "SELECT count(*) FROM pg_stat_activity WHERE datname=$1",
      [name],
    );
    if (!Number(result.rows[0].count)) break;
    await wait(100);
  }
  await root.query("DROP DATABASE " + name);
  await root.end();
}
