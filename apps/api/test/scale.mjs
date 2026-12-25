import { fork } from "node:child_process";
import { createInterface } from "node:readline";
import { balance } from "../../../scripts/balance.mjs";
import { createServer, connect } from "node:net";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { setTimeout as wait } from "node:timers/promises";
import assert from "node:assert/strict";
import pg from "pg";
import { WebSocket } from "ws";
import { parseConfig } from "../dist/config.js";

const config = parseConfig(process.env),
  host = "127.0.0.1";
const url = new URL(config.DIRECT_URL),
  redis = new URL(config.REDIS_URL);
assert.equal(url.hostname, host);
assert.equal(redis.hostname, host);
const count = Number(process.argv[2] ?? 100);
assert([50, 100, 200].includes(count));
const root = new pg.Pool({ connectionString: url.href });
const name = "scale_" + randomUUID().replaceAll("-", "");
url.pathname = "/" + name;
const db = new pg.Pool({ connectionString: url.href });
const children = [],
  wires = new Set(),
  errors = [];
let offline = false,
  front,
  created = false;
// Only this run's Redis traffic passes through the fault injector.
const redisPort = Number(redis.port || 6379);
const bridge = createServer((s) => {
  if (offline) return s.destroy();
  const target = connect(redisPort, host);
  for (const stream of [s, target]) {
    wires.add(stream);
    stream.on("error", () => stream.destroy());
    stream.on("close", () => {
      wires.delete(stream);
      s.destroy();
      target.destroy();
    });
  }
  s.pipe(target).pipe(s);
});
async function until(test, label) {
  const end = Date.now() + 30000;
  while (!(await test())) {
    if (errors.length) throw Error(errors[0]);
    if (Date.now() > end) throw Error("Timeout: " + label);
    await wait(20);
  }
}
async function listen(s) {
  s.listen(0, host);
  await once(s, "listening");
  return s.address().port;
}
async function free() {
  const s = createServer(),
    p = await listen(s);
  await new Promise((r) => s.close(r));
  return p;
}
function start(port) {
  const child = fork(new URL("../dist/server.js", import.meta.url), [], {
    silent: true,
    env: {
      ...process.env,
      PORT: String(port),
      LOG_LEVEL: "info",
      DATABASE_URL: url.href,
      DIRECT_URL: url.href,
      REDIS_URL: redis.href,
      GROQ_API_KEY: "",
      GEMINI_API_KEY: "",
      GROQ_FREE_ENABLED: "false",
      SIMULATOR_ENABLED: "true",
      SIMULATOR_INTERVAL_MS: "500",
    },
  });
  children.push(child);
  child.port = port;
  child.stderr.resume();
  createInterface({ input: child.stdout }).on("line", (line) => {
    try {
      const msg = JSON.parse(line);
      if (msg.msg === "Simulator elected")
        console.log("Elected", child.pid, "backend", msg.backend);
      if (msg.msg === "Simulator session failed. Retrying")
        errors.push("Simulator error " + msg.code);
    } catch {
      /* Ignore non-JSON runtime notices. */
    }
  });
  child.done = once(child, "exit");
  return child;
}
const peers = Array.from({ length: count }, () => ({
  frames: [],
  times: [],
  events: new Set(),
  syncedThrough: 0,
  closed: false,
}));
async function open(p, port) {
  p.closed = false;
  const since = p.frames.length;
  const ws = (p.ws = new WebSocket(
    "ws://" + host + ":" + port + "/ws?matchId=demo&sync=1&since=" + since,
  ));
  let synced = false;
  ws.on("error", () => errors.push("Unexpected socket error"));
  ws.on("close", (code) => {
    p.closed = true;
    p.code = code;
  });
  ws.on("message", (data) => {
    const e = JSON.parse(data);
    if (e.type === "synced") {
      if (e.through !== p.frames.length) errors.push("Invalid replay boundary");
      p.syncedThrough = e.through;
      synced = true;
      return;
    }
    if (e.type === "ball") {
      if (e.seq !== p.frames.length + 1)
        errors.push("Duplicate or out of order " + e.seq);
      p.frames.push(e);
      p.times.push(Date.now());
    } else if (e.eventId) {
      if (p.events.has(e.eventId))
        errors.push("Repeated side event " + e.eventId);
      p.events.add(e.eventId);
    }
  });
  await until(() => synced, "synchronized client");
}
const head = async () =>
  Number(
    (await db.query('SELECT "lastSeq" FROM "Match" WHERE id=\'demo\'')).rows[0]
      .lastSeq,
  );
const through = (seq, list = peers) =>
  until(() => list.every((p) => p.frames.length >= seq), "fan delivery " + seq);
async function status(c) {
  try {
    return (await fetch("http://" + host + ":" + c.port + "/api/ready")).status;
  } catch {
    return 0;
  }
}
const allReady = async (list, code) =>
  (await Promise.all(list.map(status))).every((x) => x === code);
const audit = async () =>
  (await db.query("SELECT seq::int,pid,started FROM proof ORDER BY seq")).rows;
const unique = (rows) => [...new Set(rows.map((r) => r.pid))];
async function drain(child) {
  child.send("drain");
  const [code] = await child.done;
  assert.equal(code, 0);
}
try {
  await root.query("CREATE DATABASE " + name);
  created = true;
  for (const d of readdirSync("prisma/migrations", { withFileTypes: true })
    .filter((x) => x.isDirectory())
    .map((x) => x.name)
    .sort())
    await db.query(
      readFileSync("prisma/migrations/" + d + "/migration.sql", "utf8"),
    );
  // In the disposable DB only, require the inserting backend to own the lock.
  // Record a transaction timestamp, not a client-side estimate of publication.
  await db.query(`CREATE TABLE proof(seq bigint PRIMARY KEY,pid int,started timestamptz);
CREATE FUNCTION check_writer() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
IF NOT EXISTS(SELECT 1 FROM pg_locks WHERE pid=pg_backend_pid() AND locktype='advisory' AND classid=126263 AND objid=1 AND objsubid=2 AND granted) THEN RAISE EXCEPTION 'unfenced write'; END IF;
INSERT INTO proof VALUES(NEW.seq,split_part(current_setting('application_name'),'-',3)::int,transaction_timestamp());
RETURN NEW;
END $$;
CREATE TRIGGER verify_leader BEFORE INSERT ON "Ball" FOR EACH ROW EXECUTE FUNCTION check_writer();
UPDATE "Match" SET "nextTick"=now()+interval '2 minutes' WHERE id='demo'`);
  const a = await free(),
    b = await free();
  redis.port = String(await listen(bridge));
  const gateways = [start(a), start(b)];
  front = await balance([a, b]);
  await until(() => front.healthy.length === 2, "two ready gateways");
  await until(
    async () =>
      Number(
        (
          await db.query(
            "SELECT count(*) FROM pg_stat_activity WHERE datname=current_database() AND application_name LIKE 'krikbuzz-simulator-%'",
          )
        ).rows[0].count,
      ) === 2,
    "two contenders",
  );
  await Promise.all(
    peers.map((p) => {
      return open(p, front.port);
    }),
  );
  assert.equal(front.counts.get(a), count / 2);
  assert.equal(front.counts.get(b), count / 2);
  await db.query('UPDATE "Match" SET "nextTick"=NULL WHERE id=\'demo\'');
  await through(10);
  const initial = await audit();
  const [pid] = unique(initial);
  assert.equal(unique(initial).length, 1);
  const leader = gateways.find((c) => c.pid === pid),
    standby = gateways.find((c) => c !== leader);
  assert(leader);
  await until(
    () => peers.every((p) => p.events.size > 0),
    "Redis side delivery",
  );
  console.log(
    "PASS shared stream and Redis side events",
    count,
    "clients",
    pid,
  );
  offline = true;
  for (const s of wires) s.destroy();
  await until(() => allReady(gateways, 503), "degraded readiness");
  const cutoff = await head();
  await through(cutoff + 4);
  const backlog = async () =>
    Number(
      (
        await db.query(
          `SELECT count(*) FROM "OutboxEvent" WHERE "publishedAt" IS NULL AND payload->>'type'='ball' AND (payload->>'seq')::int BETWEEN $1 AND $2`,
          [cutoff + 1, cutoff + 4],
        )
      ).rows[0].count,
    );
  assert.equal(await backlog(), 4);
  offline = false;
  await until(() => allReady(gateways, 200), "restored readiness");
  await until(async () => (await backlog()) === 0, "outbox recovered");
  const prior = new Set(peers.flatMap((p) => [...p.events]));
  const restored = await head();
  await through(restored + 8);
  const common = [...peers[0].events].filter((id) =>
    peers.every((p) => p.events.has(id)),
  );
  const resumed = common.filter((id) => !prior.has(id));
  assert(
    resumed.length > 0,
    "Missing shared Pub/Sub notification after recovery",
  );
  const steady = await audit();
  assert.deepEqual(unique(steady), [pid]);
  const stopAt = Date.now();
  leader.kill("SIGKILL");
  await leader.done;
  await until(
    () => peers.filter((p) => p.closed).length === count / 2,
    "single gateway lost",
  );
  const dropped = peers.filter((p) => p.closed),
    survivors = peers.filter((p) => !p.closed);
  const baseline = Math.min(...peers.map((p) => p.frames.length));
  const cursors = dropped.map((p) => p.frames.length);
  await through(baseline + 4, survivors);
  await until(
    () => front.healthy.length === 1 && front.healthy[0] === standby.port,
    "balancer failover",
  );
  await Promise.all(dropped.map((p) => open(p, front.port)));
  const replayed = dropped.reduce(
    (n, p, i) => n + p.syncedThrough - cursors[i],
    0,
  );
  assert(replayed >= 3 * dropped.length);
  const end = (await head()) + 4;
  await through(end);
  const proof = (await audit()).slice(0, end);
  assert.deepEqual(unique(proof), [pid, standby.pid]);
  const first = proof.find((r) => r.pid === standby.pid);
  const takeover = first.started.getTime() - stopAt;
  const rows = (
    await db.query('SELECT outcome FROM "Ball" WHERE seq<=$1 ORDER BY seq', [
      end,
    ])
  ).rows.map((r) => r.outcome);
  assert.equal(rows.length, end);
  for (const p of peers) assert.deepEqual(p.frames.slice(0, end), rows);
  function latency(group, start, stop) {
    const ms = group
      .flatMap((p) =>
        proof
          .slice(start - 1, stop)
          .map((r) => p.times[r.seq - 1] - r.started.getTime()),
      )
      .sort((a, b) => a - b);
    assert(
      ms[0] >= 0 && ms.at(-1) <= 1000,
      "clock skew or >1s latency " + ms[0] + ".." + ms.at(-1),
    );
    return {
      samples: ms.length,
      min: ms[0],
      median: ms[Math.ceil(ms.length * 0.5) - 1],
      p99: ms[Math.ceil(ms.length * 0.99) - 1],
      p95: ms[Math.ceil(ms.length * 0.95) - 1],
      max: ms.at(-1),
    };
  }
  await drain(standby);
  await until(() => peers.every((p) => p.closed), "connection drain");
  assert(peers.every((p) => p.code === 1012));
  assert.deepEqual(errors, []);
  const report = {
    timestamp: new Date().toISOString(),
    platform: process.platform,
    node: process.version,
    clients: count,
    gateways: gateways.map((c) => ({
      pid: c.pid,
      port: c.port,
      initialConnections: count / 2,
      latencyMs: latency(c === leader ? dropped : survivors, 1, baseline),
    })),
    simulatorIntervalMs: 500,
    firstWriter: pid,
    secondWriter: standby.pid,
    firstSequenceAfterTakeover: first.seq,
    takeoverMs: takeover,
    leaderLockCheckedInDatabase: true,
    redis: {
      firstOfflineSeq: cutoff + 1,
      unpublishedBalls: 4,
      recovered: 4,
      readiness: [200, 503, 200],
      commonSideEventIds: common,
      postRecoveryIds: resumed,
      offlineLatencyMs: latency(peers, cutoff + 1, cutoff + 4),
    },
    crossGatewayReconnects: dropped.length,
    replayedThroughReconnect: replayed,
    deliveries: end,
    expected: count * end,
    verifiedAgainstPostgres: rows.length * count,
    missing: 0,
    duplicates: 0,
    outOfOrder: 0,
    liveLatencyMs: latency(peers, 1, baseline),
    survivorLatencyMs: latency(survivors, baseline + 1, end),
    drainedWith1012: count,
  };
  console.log(JSON.stringify(report, null, 2));
  writeFileSync(
    (process.env.RELEASE_RUN === "true"
      ? "docs/release/scale-"
      : "docs/scale-") +
      count +
      ".json",
    JSON.stringify(report, null, 2) + "\n",
  );
} finally {
  for (const p of peers) p.ws?.terminate();
  front?.close();
  for (const child of children)
    if (child.exitCode === null && child.signalCode === null) child.kill();
  await Promise.allSettled(children.map((c) => c.done));
  bridge.close();
  for (const s of wires) s.destroy();
  await db.end();
  if (created) {
    await until(
      async () =>
        Number(
          (
            await root.query(
              "SELECT count(*) FROM pg_stat_activity WHERE datname=$1",
              [name],
            )
          ).rows[0].count,
        ) === 0,
      "database cleanup",
    );
    await root.query("DROP DATABASE " + name);
  }
  await root.end();
}
