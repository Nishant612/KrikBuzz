import express from "express";
import { pino } from "pino";
import { parseConfig } from "../dist/config.js";
import { infrastructure } from "../dist/infra.js";
import { database } from "../dist/db.js";
import { accounts } from "../dist/auth/service.js";
import { createApp } from "../dist/app.js";
import { gateway } from "../dist/websocket/hub.js";
import { attachChat } from "../dist/chat/routes.js";
import pg from "pg";
import { once } from "node:events";

const config = parseConfig(process.env);
if (
  !process.send ||
  !/^\/chat_test_[a-f0-9]{32}$/.test(new URL(config.DATABASE_URL).pathname)
)
  throw Error("Test child only");
const log = pino({ level: "silent" });
const db = database(config.DATABASE_URL),
  infra = infrastructure(config);
const pool = new pg.Pool({ connectionString: config.DATABASE_URL });
const router = express.Router();
async function fixture(text) {
  if (text === "provider unavailable") throw Error("simulated timeout");
  if (text === "invalid reply") return { allowed: "yes" };
  if (text === "targeted fixture")
    return {
      allowed: false,
      category: "harassment",
      reason: "Synthetic abuse",
    };
  return { allowed: true, category: "safe", reason: "Synthetic banter" };
}
attachChat(router, pool, accounts(db, config), infra.chatLimit, fixture, log);
const server = createApp(log, infra.ready, router).listen(0, "127.0.0.1");
await once(server, "listening");
const hub = gateway(server, config, log);
process.send(server.address().port);
process.once("disconnect", async () => {
  await hub.close();
  server.close();
  server.closeAllConnections();
  await Promise.all([db.$disconnect(), pool.end(), infra.close()]);
});
