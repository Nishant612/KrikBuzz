import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { once } from "node:events";
import { setTimeout as wait } from "node:timers/promises";
import pg from "pg";
import { pino } from "pino";
import { WebSocket } from "ws";
import { parseConfig } from "../dist/config.js";
import { database } from "../dist/db.js";
import { accounts } from "../dist/auth/service.js";
import { createApp } from "../dist/app.js";
import { simulator } from "../dist/cricket/runtime.js";
import { roster, tick } from "../dist/cricket/store.js";
import { advance, initial } from "../dist/cricket/engine.js";
import { attachPredictions } from "../dist/predictions/routes.js";
import { submit } from "../dist/predictions/service.js";
import { settle } from "../dist/predictions/scoring.js";
import { gateway } from "../dist/websocket/hub.js";
const cfg = parseConfig(process.env);
const url = new URL(cfg.DIRECT_URL);
assert.equal(url.hostname, "127.0.0.1");
assert.equal(new URL(cfg.REDIS_URL).hostname, "127.0.0.1");
const root = new pg.Pool({ connectionString: url.href });
const name = "predictions_test_" + randomUUID().replaceAll("-", "");
await root.query("CREATE DATABASE " + name);
url.pathname = "/" + name;
const config = {
  ...cfg,
  DATABASE_URL: url.href,
  DIRECT_URL: url.href,
  SIMULATOR_ENABLED: false,
};
const pool = new pg.Pool({
  connectionString: url.href,
  max: 16,
  statement_timeout: 8000,
});
const db = database(url.href),
  log = pino({ level: "silent" });
const auth = accounts(db, config),
  game = simulator(config, log);
attachPredictions(game.router, game.pool, auth);
const server = createApp(log, async () => true, game.router).listen(
  0,
  "127.0.0.1",
);
let hub, socket;
const events = [];
async function until(check, label) {
  const end = Date.now() + 8000;
  while (!(await check())) {
    if (Date.now() > end) throw Error("Timeout " + label);
    await wait(20);
  }
}
try {
  for (const d of readdirSync("prisma/migrations", { withFileTypes: true })
    .filter((x) => x.isDirectory())
    .map((x) => x.name)
    .sort())
    await pool.query(
      readFileSync("prisma/migrations/" + d + "/migration.sql", "utf8"),
    );
  const teams = await roster(pool);
  const fan = await auth.register({
    email: "fan@example.com",
    name: "Fan",
    password: randomUUID(),
  });
  const other = await auth.register({
    email: "other@example.com",
    name: "Second",
    password: randomUUID(),
  });
  const third = await auth.register({
    email: "third@example.com",
    name: "Third",
    password: randomUUID(),
  });
  hub = gateway(server, config, log);
  const host = "127.0.0.1:" + server.address().port;
  const base = "http://" + host + "/api/matches";
  socket = new WebSocket("ws://" + host + "/ws?matchId=demo&since=0");
  socket.on("message", (data) => events.push(JSON.parse(data.toString())));
  await once(socket, "open");
  const headers = (token) =>
    token ? { Authorization: "Bearer " + token } : {};
  const post = (token, body, id = "demo") =>
    fetch(base + "/" + id + "/predictions", {
      method: "POST",
      headers: { ...headers(token), "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  async function board(token) {
    const r = await fetch(base + "/demo/leaderboard", {
      headers: headers(token),
    });
    assert.equal(r.status, 200);
    return r.json();
  }
  const match = async () => (await (await fetch(base)).json()).matches[0];
  const seeds = new Map();
  for (let k = 0; k < 50000 && seeds.size < 11; k++) {
    const p = advance(initial(k)).event.play;
    if (!seeds.has(p)) seeds.set(p, k);
  }
  async function prepare(play) {
    assert(seeds.has(play));
    await pool.query(
      `UPDATE "Match" SET state=jsonb_set(state,'{seed}',to_jsonb($1::bigint))`,
      [seeds.get(play)],
    );
  }
  async function ball(play) {
    await prepare(play);
    const e = await tick(pool, teams, 0, seeds.get(play));
    assert.equal(e.play, play);
    return e;
  }
  const pick = { innings: 1, over: 2, bucket: "0-5" };
  assert.equal((await post(null, pick)).status, 401);
  assert.equal((await post("invalid", pick)).status, 401);
  assert.equal((await post(fan.token, { ...pick, points: 10 })).status, 400);
  assert.equal((await post(fan.token, pick, "missing")).status, 404);
  assert.equal((await post(fan.token, pick)).status, 409);
  await ball(0);
  assert.deepEqual((await match()).predictionWindow, {
    cycle: 1,
    innings: 1,
    over: 2,
  });
  assert.equal((await post(fan.token, { ...pick, cycle: 2 })).status, 409);
  assert.equal((await post(fan.token, { ...pick, over: 3 })).status, 409);
  const duplicates = await Promise.all(
    Array.from({ length: 32 }, () => post(fan.token, pick)),
  );
  assert.equal(duplicates.filter((r) => r.status === 201).length, 1);
  assert.equal(duplicates.filter((r) => r.status === 409).length, 31);
  assert.equal(
    (await post(other.token, { ...pick, bucket: "6-10" })).status,
    201,
  );
  assert.equal(
    (await post(third.token, { ...pick, bucket: "11+" })).status,
    201,
  );
  const lateIds = Array.from({ length: 8 }, () => randomUUID());
  const ids = Array.from({ length: 60 }, () => randomUUID());
  await pool.query(
    `INSERT INTO "User"(id,email,name,"passwordHash") SELECT id,id::text||'@example.org','Tester','$argon2id$fixture' FROM unnest($1::uuid[]) id`,
    [[...ids, ...lateIds]],
  );
  const accepted = await Promise.all(
    ids.map((id) => submit(pool, "demo", id, pick)),
  );
  assert(accepted.every((a) => a.status === 201));
  console.log(
    "PASS 32 duplicate POSTs: one accepted, 31 conflicts. 60 concurrent distinct submissions accepted.",
  );
  for (let j = 0; j < 5; j++) await ball("W");
  await prepare("Wd");
  // Hold the over to pause the simulator after it takes the match lock.
  const barrier = await pool.connect();
  await barrier.query("BEGIN");
  await barrier.query('SELECT 1 FROM "Over" WHERE number=2 FOR UPDATE');
  const racing = tick(pool, teams, 0);
  let late;
  try {
    await until(
      async () =>
        Number(
          (
            await pool.query(
              `SELECT count(*) FROM pg_stat_activity WHERE datname=current_database() AND wait_event_type='Lock' AND (query LIKE 'INSERT INTO "Over"%' OR query LIKE 'SELECT public.kb_commit_delivery(%')`,
            )
          ).rows[0].count,
        ) > 0,
      "first-ball lock",
    );
    late = Promise.all(lateIds.map((id) => submit(pool, "demo", id, pick)));
    await until(
      async () =>
        Number(
          (
            await pool.query(
              `SELECT count(*) FROM pg_stat_activity WHERE datname=current_database() AND wait_event_type='Lock' AND query LIKE '%FROM "Match"%FOR SHARE%'`,
            )
          ).rows[0].count,
        ) >= 8,
      "queued fans",
    );
  } finally {
    await barrier.query("COMMIT");
    barrier.release();
  }
  assert.equal((await racing).play, "Wd");
  assert(
    (await late).every((x) => x.body.error === "Prediction window closed"),
  );
  assert.equal((await post(fan.token, pick)).status, 409);
  assert.equal((await board(fan.token)).predictions[0].status, "locked");
  console.log("PASS eight queued submissions rejected at the opening wide");
  const key = { matchId: "demo", cycle: 1, innings: 1, over: 2 };
  async function retry() {
    const c = await pool.connect();
    try {
      await c.query("BEGIN");
      const done = await settle(c, key);
      await c.query("COMMIT");
      return done;
    } finally {
      c.release();
    }
  }
  assert.equal(await retry(), false);
  for (const play of [1, 1, 1, 1, 0]) await ball(play);
  await pool.query(
    `INSERT INTO "OutboxEvent"(id,payload) VALUES ('demo:1:1:2:leaderboard_update','{}')`,
  );
  await prepare(0);
  await assert.rejects(tick(pool, teams, 0), { code: "23505" });
  assert.equal((await board()).leaderboard.length, 0);
  assert.equal((await board(fan.token)).predictions[0].points, null);
  await pool.query(
    `DELETE FROM "OutboxEvent" WHERE id='demo:1:1:2:leaderboard_update'`,
  );
  await ball(0);
  assert(
    (await Promise.all(Array.from({ length: 24 }, retry))).every((v) => !v),
  );
  const publicBoard = await board();
  assert.equal(publicBoard.leaderboard.length, 50);
  assert.equal(publicBoard.me, null);
  assert.deepEqual(publicBoard.predictions, []);
  assert.equal((await board(fan.token)).me.totalPoints, 10);
  assert.equal((await board(other.token)).me.totalPoints, 3);
  const last = (await board(third.token)).me;
  assert.deepEqual(
    [last.rank, last.totalPoints, last.attempts, last.accuracy],
    [63, 0, 1, 0],
  );
  const order = [fan.user.id, ...ids].sort();
  assert.deepEqual(
    publicBoard.leaderboard.map((r) => r.userId),
    order.slice(0, 50),
  );
  await until(
    () => events.some((e) => e.type === "leaderboard_update"),
    "live leaderboard",
  );
  const updates = events.filter((e) => e.type === "leaderboard_update");
  assert.equal(updates.length, 1);
  assert.deepEqual(updates[0].top, publicBoard.leaderboard.slice(0, 10));
  assert.equal(updates[0].runs, 5);
  for (const type of ["prediction_open", "prediction_locked"])
    assert(events.some((e) => e.type === type && e.over === 2));
  console.log(
    "PASS rollback, 24 repeat settlements, live top 10, 63 ranks, 10/3/0 scoring and tie ordering",
  );
  const next = { ...pick, over: 3, bucket: "6-10" };
  // Reverse the race: a submitting fan holds a match share lock while waiting for the over.
  const gate = await pool.connect();
  await gate.query("BEGIN");
  await gate.query('SELECT 1 FROM "Over" WHERE number=3 FOR UPDATE');
  const earlier = post(fan.token, next);
  try {
    await until(
      async () =>
        Number(
          (
            await pool.query(
              `SELECT count(*) FROM pg_stat_activity WHERE datname=current_database() AND wait_event_type='Lock' AND query LIKE '%FROM "Over"%FOR SHARE%'`,
            )
          ).rows[0].count,
        ) > 0,
      "fan share lock",
    );
    assert.equal(await tick(pool, teams, 0), null);
  } finally {
    await gate.query("COMMIT");
    gate.release();
  }
  assert.equal((await earlier).status, 201);
  console.log(
    "PASS submission wins the reverse race; simulator defers before no-ball",
  );
  await ball("Nb");
  assert.equal((await post(other.token, next)).status, 409);
  await ball(0);
  assert.equal((await post(fan.token, { ...pick, over: 4 })).status, 201);
  for (let j = 0; j < 5; j++) await ball("W");
  const chase = { innings: 2, over: 1, bucket: "6-10" };
  assert.deepEqual((await match()).predictionWindow, {
    cycle: 1,
    innings: 2,
    over: 1,
  });
  assert.equal((await post(fan.token, chase)).status, 201);
  await ball(6);
  await ball(1);
  const final = await board(fan.token);
  assert.equal(final.predictions.at(-1).runs, 7);
  assert.equal(final.predictions.at(-1).points, 10);
  assert.equal(final.predictions.at(-2).status, "void");
  assert.deepEqual(
    [
      final.me.totalPoints,
      final.me.attempts,
      final.me.correctPredictions,
      final.me.accuracy,
    ],
    [23, 3, 2, 66.67],
  );
  assert.equal(final.predictionWindow, null);
  await ball(0);
  assert.deepEqual((await board()).leaderboard, []);
  assert.equal((await post(fan.token, { ...pick, cycle: 1 })).status, 409);
  assert.equal((await post(fan.token, { ...pick, cycle: 2 })).status, 201);
  console.log(
    "PASS opening no-ball, partial chase, void over, cycle rollover and stale rejection",
  );
} finally {
  socket?.terminate();
  await hub?.close();
  server.close();
  server.closeAllConnections();
  await Promise.all([game.close(), db.$disconnect(), pool.end()]);
  await until(
    async () =>
      (
        await root.query(
          "SELECT count(*)::int n FROM pg_stat_activity WHERE datname=$1",
          [name],
        )
      ).rows[0].n === 0,
    "disconnect database clients",
  );
  await root.query("DROP DATABASE " + name);
  await root.end();
}

