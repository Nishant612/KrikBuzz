import pg from "pg";
import { randomUUID } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { createServer as proxy, connect } from "node:net";
import { once } from "node:events";
import { setTimeout as wait } from "node:timers/promises";
import assert from "node:assert/strict";
import { WebSocket } from "ws";
import { pino } from "pino";
import { gateway } from "../dist/websocket/hub.js";
import { tick, roster } from "../dist/cricket/store.js";
import { parseConfig } from "../dist/config.js";

const config = parseConfig(process.env);
const url = new URL(config.DIRECT_URL),
  redis = new URL(config.REDIS_URL);
assert.equal(url.hostname, "127.0.0.1");
assert.equal(redis.hostname, "127.0.0.1");
const count = Number(process.argv[2] ?? 50);
assert([50, 100, 200].includes(count));
const admin = new pg.Pool({ connectionString: url.href });
const name = "ws_test_" + randomUUID().replaceAll("-", "");
await admin.query("CREATE DATABASE " + name);
url.pathname = "/" + name;
const db = new pg.Pool({ connectionString: url.href });
const server = createServer();
const wires = new Set();
let offline = false;
// Disconnect only this test's Redis sockets, never the developer's container.
const bridge = proxy((socket) => {
  if (offline) {
    socket.destroy();
    return;
  }
  const target = connect(Number(redis.port), redis.hostname);
  for (const s of [target, socket]) {
    wires.add(s);
    s.on("error", () => s.destroy());
    s.on("close", () => {
      wires.delete(s);
      target.destroy();
      socket.destroy();
    });
  }
  socket.pipe(target).pipe(socket);
});
const peers = Array.from({ length: count }, () => ({
  seq: 0,
  seen: [],
  socket: null,
  replaying: false,
}));
const starts = new Map(),
  latencies = [],
  errors = [];
let hub,
  seq = 0,
  duplicates = 0,
  outOfOrder = 0,
  replayed = 0,
  expectedLive = 0;
async function until(test, label) {
  const end = performance.now() + 12000;
  while (!(await test())) {
    if (performance.now() > end) throw Error("Timed out: " + label);
    await wait(10);
  }
}
try {
  for (const d of readdirSync("prisma/migrations", { withFileTypes: true })
    .filter((x) => x.isDirectory())
    .map((x) => x.name)
    .sort())
    await db.query(
      readFileSync("prisma/migrations/" + d + "/migration.sql", "utf8"),
    );
  const teams = await roster(db);
  for (const s of [bridge, server]) {
    s.listen(0, "127.0.0.1");
    await once(s, "listening");
  }
  const proxyUrl = new URL(redis.href);
  proxyUrl.port = String(bridge.address().port);
  hub = gateway(
    server,
    { ...config, DATABASE_URL: url.href, REDIS_URL: proxyUrl.href },
    pino({ level: "silent" }),
  );
  const endpoint =
    "ws://127.0.0.1:" + server.address().port + "/ws?matchId=demo&since=";
  async function open(p) {
    const socket = new WebSocket(endpoint + p.seq);
    p.socket = socket;
    socket.on("error", (e) => errors.push(e.name));
    socket.on("message", (data) => {
      const at = performance.now(),
        ball = JSON.parse(data.toString());
      if (ball.type !== "ball") return;
      if (ball.seq <= p.seq) duplicates++;
      if (ball.seq !== p.seq + 1) outOfOrder++;
      p.seen.push(ball.seq);
      p.seq = ball.seq;
      if (p.replaying) replayed++;
      else latencies.push(at - starts.get(ball.seq));
    });
    await once(socket, "open");
  }
  async function deliver() {
    expectedLive += hub.active;
    starts.set(++seq, performance.now());
    assert.equal((await tick(db, teams, 0)).seq, seq);
    await until(
      () => peers.every((p) => !p.socket || p.seq === seq),
      "fan-out " + seq,
    );
  }
  const invalid = new WebSocket(endpoint + "-1");
  invalid.on("error", () => {});
  const [, response] = await once(invalid, "unexpected-response");
  assert.equal(response.statusCode, 400);
  response.resume();
  invalid.terminate();
  const future = new WebSocket(endpoint + "5");
  assert.equal((await once(future, "close"))[0], 1008);
  await until(() => hub.active === 0, "invalid cleanup");
  await Promise.all(peers.map(open));
  await until(() => hub.active === count && wires.size === 4, "connections");
  for (let n = 0; n < 10; n++) {
    await deliver();
    await wait(110);
  }
  await until(() => hub.relay.signals >= 10, "Redis Pub/Sub");
  const subset = peers.slice(0, count / 5);
  for (const p of subset) {
    p.socket.terminate();
    p.socket = null;
    p.replaying = true;
  }
  await until(() => hub.active === count - subset.length, "disconnect");
  for (let n = 0; n < 4; n++) await deliver();
  await Promise.all(subset.map(open));
  await until(() => subset.every((p) => p.seq === seq), "replay");
  for (const p of subset) p.replaying = false;
  assert.equal(replayed, subset.length * 4);
  // Replay a published row and ensure the duplicate signal does not duplicate a ball.
  const before = hub.relay.signals;
  await db.query(
    `UPDATE "OutboxEvent" SET "publishedAt"=NULL WHERE id='demo:1:ball'`,
  );
  await until(() => hub.relay.signals > before, "duplicate notification");
  await deliver();
  offline = true;
  for (const s of wires) s.destroy();
  await wait(100);
  await deliver();
  assert.equal(
    (
      await db.query(`SELECT "publishedAt" FROM "OutboxEvent" WHERE id=$1`, [
        "demo:" + seq + ":ball",
      ])
    ).rows[0].publishedAt,
    null,
  );
  const signals = hub.relay.signals;
  offline = false;
  // A publish can legitimately hit zero subscribers while the two sockets reconnect independently.
  await until(
    async () =>
      (
        await db.query('SELECT "publishedAt" FROM "OutboxEvent" WHERE id=$1', [
          "demo:" + seq + ":ball",
        ])
      ).rows[0].publishedAt,
    "publisher recovery",
  );
  const { createClient } = await import("redis");
  const inspector = createClient({ url: redis.href });
  inspector.on("error", () => errors.push("inspector"));
  await inspector.connect();
  try {
    const topic = "krikbuzz:" + url.pathname + ":demo";
    await until(
      async () =>
        Number((await inspector.sendCommand(["PUBSUB", "NUMSUB", topic]))[1]) >
        0,
      "resubscription",
    );
  } finally {
    inspector.destroy();
  }
  console.log("Outage event observed on Redis:", hub.relay.signals > signals);
  const recovered = hub.relay.signals;
  for (let n = 0; n < 5; n++) {
    await deliver();
    await wait(120);
  }
  await until(
    async () =>
      Number(
        (
          await db.query(
            'SELECT count(*) FROM "OutboxEvent" WHERE "publishedAt" IS NULL',
          )
        ).rows[0].count,
      ) === 0,
    "outbox drained",
  );
  await until(
    () => hub.relay.signals >= recovered + 5,
    "five fresh Pub/Sub notifications",
  );
  await wait(400);
  const all = peers.flatMap((p) => p.seen);
  for (const p of peers)
    assert.deepEqual(
      p.seen,
      Array.from({ length: seq }, (_, i) => i + 1),
    );
  assert.equal(hub.active, count);
  assert.equal(latencies.length, expectedLive);
  assert.deepEqual(errors, []);
  assert.equal(duplicates + outOfOrder, 0);
  latencies.sort((a, b) => a - b);
  const percentile = (q) =>
    Number(
      latencies[Math.max(0, Math.ceil(latencies.length * q) - 1)].toFixed(2),
    );
  const report = {
    timestamp: new Date().toISOString(),
    environment: "Local Node " + process.version + " / " + process.platform,
    clients: count,
    deliveries: seq,
    expected: seq * count,
    received: all.length,
    expectedLive,
    live: latencies.length,
    reconnected: subset.length,
    replayed,
    missing: seq * count - all.length,
    duplicates,
    outOfOrder,
    redisNotifications: hub.relay.signals,
    redisRecovery: true,
    latencyMs: {
      min: percentile(0),
      median: percentile(0.5),
      p95: percentile(0.95),
      p99: percentile(0.99),
      max: percentile(1),
    },
    withinOneSecond: latencies.every((v) => v >= 0 && v <= 1000),
  };
  console.log(report);
  assert(report.withinOneSecond);
  // Run the browser adapter with the native Node client and an in-memory IndexedDB.
  const { indexedDB } = await import("fake-indexeddb");
  globalThis.indexedDB = indexedDB;
  const { connectFeed } = await import("@krikbuzz/shared");
  const browserUrl = endpoint.split("?")[0];
  const observed = [],
    events = [],
    states = [];
  const subscribe = () =>
    connectFeed(
      browserUrl,
      "demo",
      (ball) => observed.push(ball.seq),
      (s) => states.push(s),
      (e) => events.push(e),
    );
  const stop = subscribe();
  try {
    await until(() => states.includes("live"), "browser replay");
    assert.deepEqual(
      observed,
      Array.from({ length: seq }, (_, n) => n + 1),
    );
    await db.query(
      `INSERT INTO "OutboxEvent"(id,payload,"leaseUntil") VALUES ('expired-chat',$1,now()-interval '1 second')`,
      [
        {
          type: "chat",
          matchId: "demo",
          name: "Fan",
          text: "Good shot",
          privateField: "omit",
        },
      ],
    );
    await until(() => events.length === 1, "expired claim recovery");
    assert.deepEqual(events[0], {
      type: "chat",
      matchId: "demo",
      eventId: "expired-chat",
      name: "Fan",
      text: "Good shot",
    });
  } finally {
    stop();
  }
  observed.length = 0;
  states.length = 0;
  const resume = subscribe();
  try {
    await until(() => states.includes("live"), "browser restore");
    assert.deepEqual(observed, [seq]);
  } finally {
    resume();
  }
  console.log(
    "PASS browser adapter restored score and cursor, expired lease recovered, private fields omitted",
  );
  writeFileSync(
    (process.env.RELEASE_RUN === "true"
      ? "docs/release/ws-load-"
      : "docs/ws-load-") +
      count +
      ".json",
    JSON.stringify(report, null, 2) + "\n",
  );
} finally {
  for (const p of peers) p.socket?.terminate();
  await hub?.close();
  for (const s of wires) s.destroy();
  server.close();
  bridge.close();
  try {
    await db.end();
    // PostgreSQL may still be closing sessions after the client pools drain.
    // Let them disconnect normally so idle clients never receive SQLSTATE 57P01.
    await until(async () => {
      const { rowCount } = await admin.query(
        "SELECT 1 FROM pg_stat_activity WHERE datname = $1 LIMIT 1",
        [name],
      );
      return rowCount === 0;
    }, "WebSocket test database connections to close");
    await admin.query("DROP DATABASE " + name);
  } finally {
    await admin.end();
  }
}
