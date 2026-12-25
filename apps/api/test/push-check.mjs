import assert from "node:assert/strict";
import { randomUUID, randomBytes } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { generateVAPIDKeys, generateRequestDetails } from "web-push";
import { parseConfig } from "../dist/config.js";
import { attachPush, pushBatch } from "../dist/push.js";
import { database } from "../dist/db.js";
import { accounts } from "../dist/auth/service.js";
import { routes } from "../dist/auth/routes.js";
import { createApp } from "../dist/app.js";
import { roster, tick } from "../dist/cricket/store.js";
import { pino } from "pino";
import request from "supertest";
import pg from "pg";
const pair = generateVAPIDKeys();
const cfg = parseConfig(process.env);
const url = new URL(cfg.DIRECT_URL);
assert.equal(url.hostname, "127.0.0.1");
const root = new pg.Pool({ connectionString: url.href });
const name = "push_test_" + randomUUID().replaceAll("-", "");
await root.query("CREATE DATABASE " + name);
url.pathname = "/" + name;
const config = {
  ...cfg,
  DATABASE_URL: url.href,
  DIRECT_URL: url.href,
  VAPID_PUBLIC_KEY: pair.publicKey,
  VAPID_PRIVATE_KEY: pair.privateKey,
  VAPID_SUBJECT: "mailto:test@example.org",
};
const pool = new pg.Pool({ connectionString: url.href });
const db = database(url.href);
try {
  for (const d of readdirSync("prisma/migrations", { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort())
    await pool.query(
      readFileSync("prisma/migrations/" + d + "/migration.sql", "utf8"),
    );
  const auth = accounts(db, config);
  const router = routes(auth, async () => 0);
  attachPush(router, pool, auth, config);
  const app = createApp(pino({ level: "silent" }), async () => true, router);
  const path = "/api/matches/demo/push";
  const signup = async (name) =>
    (
      await request(app)
        .post("/api/auth/signup")
        .send({
          name,
          email: name + "@example.test",
          password: "synthetic-test-pass",
        })
        .expect(201)
    ).body.token;
  const token = await signup("alice"),
    other = await signup("bob");
  const post = (data, code = 200, t = token) =>
    request(app)
      .post(path)
      .set("Authorization", "Bearer " + t)
      .send(data)
      .expect(code);
  const sub = {
    endpoint: "https://fcm.googleapis.com/fcm/send/test",
    keys: {
      p256dh: generateVAPIDKeys().publicKey,
      auth: randomBytes(16).toString("base64url"),
    },
  };
  const { endpoint } = sub;
  await request(app).post(path).send(sub).expect(401);
  for (const value of [
    "http://localhost",
    "https://fcm.googleapis.com.evil.test/test",
    "https://127.0.0.1/test",
  ])
    await post({ ...sub, endpoint: value }, 400);
  await post({ ...sub, keys: { auth: "bad" } }, 400);
  const teams = await roster(pool);
  const wicket = async () => {
    let b;
    do {
      b = await tick(pool, teams, 0);
    } while (!b.wicket);
    return b;
  };
  await wicket();
  await post(sub);
  await post(sub);
  await post(sub, 409, other);
  await post({ endpoint, action: "remove" }, 200, other);
  assert((await post({ endpoint, action: "status" })).body.enabled);
  const seen = [];
  const send = async (s, payload, id) => {
    const req = generateRequestDetails(s, payload, {
      topic: id,
      vapidDetails: {
        publicKey: pair.publicKey,
        privateKey: pair.privateKey,
        subject: config.VAPID_SUBJECT,
      },
    });
    assert(
      req.headers.Authorization &&
        req.body.length &&
        !req.body.includes("wicket"),
    );
    seen.push(JSON.parse(payload));
  };
  assert.equal(await pushBatch(pool, send), 0);
  const b = await wicket();
  await Promise.all(Array.from({ length: 6 }, () => pushBatch(pool, send)));
  await pushBatch(pool, send);
  assert.equal(seen.length, 1);
  assert.equal(seen[0].seq, b.seq);
  assert(seen[0].body.includes(b.score + "/" + b.wickets));
  console.log(
    "PASS authorization, ownership, invalid destinations, opt-in cursor, VAPID signing, encryption and six competing workers",
  );
  await wicket();
  let attempts = 0;
  const retry = async () => {
    attempts++;
    throw { statusCode: 503 };
  };
  for (let i = 0; i < 5; i++) {
    await pool.query('UPDATE "PushJob" SET "nextTry"=now()');
    await pushBatch(pool, retry);
  }
  assert.equal(attempts, 3);
  await wicket();
  await pushBatch(pool, async () => {
    throw { statusCode: 410 };
  });
  assert(!(await post({ endpoint, action: "status" })).body.enabled);
  await post(sub);
  await wicket();
  await post({ endpoint, action: "remove" });
  assert.equal(await pushBatch(pool, send), 0);
  assert.equal((await pool.query('SELECT * FROM "PushJob"')).rowCount, 0);
  console.log(
    "PASS bounded retries, expired subscription cleanup, unsubscribe and cascading job removal",
  );
} finally {
  await db.$disconnect();
  await pool.end();
  await root.query("DROP DATABASE " + name);
  await root.end();
}
