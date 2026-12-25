import pg from "pg";
import { randomUUID } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:net";
import { setTimeout as wait } from "node:timers/promises";
import assert from "node:assert/strict";
import { tick, roster } from "../dist/cricket/store.js";
import { advance, initial } from "../dist/cricket/engine.js";

const url = new URL(process.env.DIRECT_URL);
assert.equal(url.hostname, "127.0.0.1");
const root = new pg.Pool({ connectionString: url.href });
const name = "cricket_test_" + randomUUID().replaceAll("-", "");
await root.query("CREATE DATABASE " + name);
url.pathname = "/" + name;
const pool = new pg.Pool({ connectionString: url.href });
let child;
async function stop() {
  if (child && child.exitCode === null && !child.signalCode) {
    const done = once(child, "exit");
    child.kill();
    await done;
  }
}
async function launch() {
  const portProbe = createServer().listen(0, "127.0.0.1");
  await once(portProbe, "listening");
  const { port } = portProbe.address();
  await new Promise((resolve) => portProbe.close(resolve));
  child = spawn(process.execPath, ["apps/api/dist/server.js"], {
    env: {
      ...process.env,
      PORT: String(port),
      DATABASE_URL: url.href,
      DIRECT_URL: url.href,
      SIMULATOR_ENABLED: "true",
      GROQ_FREE_ENABLED:"false", AI_FAILOVER:"false", AI_PROVIDER:"groq",
      SIMULATOR_INTERVAL_MS: "3000",
      LOG_LEVEL: "error",
    },
    stdio: "inherit",
  });
  const base = "http://127.0.0.1:" + port + "/api/matches";
  for (let j = 0; j < 150; j++) {
    await wait(100);
    if (child.exitCode !== null) throw Error("Server stopped");
    if ((await fetch(base).catch(() => null))?.ok) return base;
  }
  throw Error("Startup timeout");
}
const state = async () =>
  (await pool.query('SELECT state,"lastSeq" FROM "Match"')).rows[0];
try {
  for (const dir of readdirSync("prisma/migrations", { withFileTypes: true })
    .filter((x) => x.isDirectory())
    .map((x) => x.name)
    .sort())
    await pool.query(
      readFileSync("prisma/migrations/" + dir + "/migration.sql", "utf8"),
    );
  const teams = await roster(pool);
  let seed = 0;
  while (advance(initial(seed)).event.play !== "Nb") seed++;
  let game = initial(seed);
  const race = await Promise.all(
    Array.from({ length: 8 }, () => tick(pool, teams, 60000, seed)),
  );
  assert.equal(race.filter(Boolean).length, 1);
  assert.equal(
    (
      await pool.query(
        'SELECT "lockedAt" IS NOT NULL locked FROM "Over" WHERE number=1',
      )
    ).rows[0].locked,
    true,
  );
  game = advance(game).game;
  assert.deepEqual((await state()).state, game);
  console.log(
    "PASS eight contenders, opening no-ball lock and free-hit checkpoint",
  );
  await pool.query(
    `UPDATE "Match" SET "nextTick"=null;INSERT INTO "OutboxEvent"(id,payload) VALUES ('demo:2:ball','{}')`,
  );
  await assert.rejects(tick(pool, teams, 0), { code: "23505" });
  assert.deepEqual(await state(), { lastSeq: "1", state: game });
  assert.equal(
    (await pool.query('SELECT count(*) FROM "Ball"')).rows[0].count,
    "1",
  );
  await pool.query(`DELETE FROM "OutboxEvent" WHERE id='demo:2:ball'`);
  console.log("PASS outbox failure rolls back ball, sequence and state");
  let seq = 1;
  while (!game.result) {
    const expected = advance(game);
    const actual = await tick(pool, teams, 0);
    assert.equal(actual.seq, ++seq);
    assert.deepEqual(actual, {
      ...expected.event,
      seq,
      type: "ball",
      matchId: "demo",
      batter: teams[expected.event.innings - 1].players[expected.event.batter],
      bowler:
        teams[2 - expected.event.innings].players[expected.event.bowler + 6],
    });
    game = expected.game;
    assert(seq < 500);
  }
  assert.deepEqual((await state()).state, game);
  for (const [j, i] of game.innings.entries()) {
    const {
      rows: [totals],
    } = await pool.query(
      `SELECT runs,wickets,"legalBalls" FROM "Innings" WHERE number=$1`,
      [j + 1],
    );
    assert.deepEqual(totals, {
      runs: i.runs,
      wickets: i.wickets,
      legalBalls: i.legalBalls,
    });
    for (const [table, players] of [
      ["BattingStats", i.batting],
      ["BowlingStats", i.bowling],
    ]) {
      const { rows } = await pool.query(
        'SELECT s.*,p.slot FROM "' +
          table +
          '" s JOIN "Player" p ON s."playerId"=p.id WHERE innings=$1',
        [j + 1],
      );
      for (const row of rows) {
        const player = players[row.slot - (table === "BowlingStats" ? 6 : 0)];
        for (const key of Object.keys(player).filter((k) => k !== "out"))
          assert.equal(row[key], player[key]);
      }
    }
  }
  console.log("PASS full match and player totals", seq, game.result);
  const first = await tick(pool, teams, 0);
  assert.equal(first.cycle, 2);
  assert.equal(first.seq, ++seq);
  assert.equal(
    (
      await pool.query(
        'SELECT count(*) FROM "MatchCycle" WHERE "finishedAt" IS NULL',
      )
    ).rows[0].count,
    "1",
  );
  assert.equal(
    (
      await pool.query(
        `SELECT count(*) FROM "OutboxEvent" WHERE payload->>'type'='match_reset'`,
      )
    ).rows[0].count,
    "1",
  );
  const admin = randomUUID();
  await pool.query(
    `INSERT INTO "User"(id,email,name,role,"passwordHash") VALUES ($1,'fixture@example.com','Fixture','ADMIN','$argon2id$fixture')`,
    [admin],
  );
  async function queue() {
    await pool.query(
      `INSERT INTO "SimulationRequest"(id,"matchId","adminId") VALUES ($1,'demo',$2)`,
      [randomUUID(), admin],
    );
  }
  await pool.query(`UPDATE "Match" SET "nextTick"=now()+interval '1 hour'`);
  await queue();
  assert.equal((await tick(pool, teams, 60000)).seq, ++seq);
  assert.equal(await tick(pool, teams, 60000), null);
  await queue();
  await pool.query(`UPDATE "User" SET role='FAN' WHERE id=$1`, [admin]);
  assert.equal(await tick(pool, teams, 60000), null);
  assert.equal(
    (
      await pool.query(
        'SELECT count(*) FROM "SimulationRequest" WHERE "processedAt" IS NULL',
      )
    ).rows[0].count,
    "0",
  );
  console.log("PASS single-use command and revoked admin");
  await pool.query('UPDATE "Match" SET "nextTick"=NULL');
  const base = await launch();
  const snapshot = async (url) => (await (await fetch(url)).json()).matches[0];
  async function until(url, n) {
    for (let i = 0; i < 120; i++) {
      if ((await snapshot(url)).lastSeq >= n) return;
      await wait(100);
    }
    throw Error("Missing live tick");
  }
  await until(base, seq + 4);
  const head = await snapshot(base);
  assert.equal(head.latest.seq, head.lastSeq);
  assert(head.latest.commentary?.length > 0);
  const record = (
    await pool.query(
      'SELECT commentary,"commentarySource" FROM "Ball" WHERE seq=$1',
      [head.lastSeq],
    )
  ).rows[0];
  assert.equal(record.commentary, head.latest.commentary);
  assert.equal(record.commentarySource, head.latest.commentarySource);
  console.log("PASS same delivery in snapshot and stored commentary");
  await stop();
  const saved = await state();
  const gaps = await pool.query(
    `SELECT extract(epoch FROM ("createdAt"-lag("createdAt") over(order by seq)))::float AS gap FROM "Ball" WHERE seq>$1 ORDER BY seq`,
    [seq],
  );
  const times = gaps.rows.slice(1).map((r) => r.gap);
  console.log("Live intervals (s)", times);
  assert(times.every((v) => v <= 3));
  const restarted = await launch();
  await until(restarted, Number(saved.lastSeq) + 1);
  const history = restarted + "/demo/balls?since=";
  const { balls } = await (await fetch(history + saved.lastSeq)).json();
  assert.equal(balls[0].seq, Number(saved.lastSeq) + 1);
  assert(balls[0].commentary?.length > 0);
  assert.equal(balls[0].play, advance(saved.state).event.play);
  assert.equal((await fetch(history + "-1")).status, 400);
  const full = (await (await fetch(history + "0")).json()).balls;
  assert(full.length >= Number(saved.lastSeq) + 1);
  assert(full.every((ball, index) => ball.seq === index + 1));
  assert.equal(full[0].cycle, 1);
  assert.equal(full.at(-1).cycle, 2);
  assert.equal((await snapshot(restarted)).teams[0].players.length, 11);
  await stop();
  const all = (await pool.query('SELECT seq,outcome FROM "Ball" ORDER BY seq'))
    .rows;
  assert(
    all.every((r, j) => Number(r.seq) === j + 1 && r.outcome.seq === j + 1),
  );
  assert.equal(
    (
      await pool.query(
        `SELECT count(*) FROM "OutboxEvent" WHERE payload->>'type'='ball'`,
      )
    ).rows[0].count,
    String(all.length),
  );
  console.log(
    "PASS automatic restart, HTTP replay, continuous sequences and outbox",
    all.length,
  );
} finally {
  await stop();
  await pool.end();
  await root.query("DROP DATABASE " + name + " WITH (FORCE)");
  await root.end();
}
