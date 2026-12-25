import assert from "node:assert/strict";
import { randomUUID, randomBytes } from "node:crypto";
import { SignJWT } from "jose";
import request from "supertest";
import { pino } from "pino";
import { database } from "../dist/db.js";
import { accounts } from "../dist/auth/service.js";
import { routes } from "../dist/auth/routes.js";
import { createApp } from "../dist/app.js";
import { infrastructure } from "../dist/infra.js";
import { parseConfig } from "../dist/config.js";
import { verify } from "../dist/password.js";
const cfg = parseConfig(process.env);
for (const url of [cfg.DATABASE_URL, cfg.REDIS_URL])
  assert.equal(new URL(url).hostname, "127.0.0.1");
const db = database(cfg.DATABASE_URL);
const infra = infrastructure(cfg);
const prefix = randomUUID();
const log = pino({ level: "silent" });
const app = createApp(
  log,
  infra.ready,
  routes(accounts(db, cfg), (ip) => infra.limit(prefix + ip)),
);
const client = request(app);
const email = prefix + "@example.com";
const password = randomBytes(18).toString("hex");
const fan = { name: "Contract Fan", email, password };
const signup = "/api/auth/signup",
  login = "/api/auth/login",
  simulate = "/api/matches/demo/simulate";
let command;
let stage = "infrastructure";
function passed(next) {
  console.log("PASS", stage);
  stage = next;
}
try {
  assert(await infra.ready());
  passed("input validation and role escalation");
  await client
    .post(signup)
    .send({ ...fan, role: "ADMIN" })
    .expect(400);
  await client
    .post(signup)
    .send({ ...fan, password: "short" })
    .expect(400);
  await client
    .post(signup)
    .send({ ...fan, email: "invalid" })
    .expect(400);
  await client.post(login).type("json").send("{").expect(400);
  await client
    .post(login)
    .send({ padding: "a".repeat(18000) })
    .expect(413);
  passed("concurrent signup, normalization, duplicate and hash");
  const responses = await Promise.all(
    [fan, { ...fan, email: " " + email.toUpperCase() + " " }].map((input) =>
      client.post(signup).send(input),
    ),
  );
  assert.deepEqual(responses.map((r) => r.status).sort(), [201, 409]);
  const session = responses.find((r) => r.status === 201).body;
  assert.deepEqual(Object.keys(session).sort(), ["token", "user"]);
  assert.deepEqual(Object.keys(session.user).sort(), [
    "email",
    "id",
    "name",
    "role",
  ]);
  assert.equal(session.user.role, "FAN");
  assert.equal(session.user.email, email);
  const stored = await db.user.findUniqueOrThrow({ where: { email } });
  assert(stored.passwordHash.startsWith("$argon2id$"));
  assert(await verify(stored.passwordHash, password));
  await assert.rejects(
    db.user.create({
      data: {
        email: email.toUpperCase(),
        name: "Invalid",
        passwordHash: stored.passwordHash,
      },
    }),
    (e) => e.code === "P2004" || e.message.includes("normalized_email"),
  );
  passed("login, public projection and wrong credentials");
  const result = await client
    .post(login)
    .send({ email: email.toUpperCase(), password })
    .expect(200);
  assert.deepEqual(result.body.user, session.user);
  const bad = await client
    .post(login)
    .send({ email, password: password + "x" })
    .expect(401);
  await client
    .post(login)
    .send({ email: "missing-" + email, password })
    .expect(401, bad.body);
  await client
    .get("/api/auth/me")
    .set("Authorization", "Bearer " + session.token)
    .expect(200, { user: session.user });
  passed("missing, malformed, expired and invalid signatures");
  await client.post(simulate).expect(401);
  const key = Buffer.from(cfg.JWT_SECRET);
  async function sign(secret, expiry) {
    const jwt = new SignJWT({ role: "ADMIN" })
      .setProtectedHeader({ alg: "HS256", typ: "JWT" })
      .setIssuer("krikbuzz-api")
      .setAudience("krikbuzz")
      .setSubject(stored.id)
      .setIssuedAt();
    if (expiry) jwt.setExpirationTime(expiry);
    return jwt.sign(secret);
  }
  for (const header of [
    "Basic abc",
    "Bearer malformed",
    "Bearer " + (await sign(key, 1)),
    "Bearer " + (await sign(randomBytes(32), "1h")),
    "Bearer " + (await sign(key)),
  ])
    await client.post(simulate).set("Authorization", header).expect(401);
  passed("fan denied even with a signed admin claim");
  for (const token of [result.body.token, await sign(key, "1h")])
    await client
      .post(simulate)
      .set("Authorization", "Bearer " + token)
      .expect(403);
  assert.equal(
    await db.simulationRequest.count({ where: { adminId: stored.id } }),
    0,
  );
  passed("real seeded admin login and durable request");
  const admin = await client
    .post(login)
    .send({
      email: process.env.ADMIN_EMAIL,
      password: process.env.ADMIN_PASSWORD,
    })
    .expect(200);
  assert.equal(admin.body.user.role, "ADMIN");
  assert(!("passwordHash" in admin.body.user));
  const bearer = "Bearer " + admin.body.token;
  await client
    .post("/api/matches/unknown/simulate")
    .set("Authorization", bearer)
    .expect(404);
  const accepted = await client
    .post(simulate)
    .set("Authorization", bearer)
    .expect(202);
  command = accepted.body.requestId;
  assert(command);
  assert.equal(
    (await db.simulationRequest.findUniqueOrThrow({ where: { id: command } }))
      .adminId,
    admin.body.user.id,
  );
  passed("Redis rate limit and retry hint");
  const limited = request(
    createApp(
      log,
      infra.ready,
      routes(accounts(db, cfg), () => infra.limit("limit-" + prefix)),
    ),
  );
  for (let i = 0; i < 20; i++) await limited.post(login).send({}).expect(400);
  const denied = await limited.post(login).send({}).expect(429);
  assert(Number(denied.headers["retry-after"]) > 0);
  passed("deleted user token revocation");
  await db.user.delete({ where: { email } });
  await client
    .get("/api/auth/me")
    .set("Authorization", "Bearer " + session.token)
    .expect(401);
  passed("cleanup");
} catch (error) {
  console.error(
    "FAIL",
    stage,
    error.code ?? error.name,
    error.stack?.split("\n").find((line) => line.includes("auth-check.mjs:")),
  );
  process.exitCode = 1;
} finally {
  if (command)
    await db.simulationRequest.deleteMany({ where: { id: command } });
  await db.user.deleteMany({ where: { email } });
  await Promise.all([db.$disconnect(), infra.close()]);
}
