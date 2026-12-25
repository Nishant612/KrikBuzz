import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import request from "supertest";
import { pino } from "pino";
import { database } from "../dist/db.js";
import { accounts } from "../dist/auth/service.js";
import { routes } from "../dist/auth/routes.js";
import { createApp } from "../dist/app.js";
import { parseConfig } from "../dist/config.js";
const cfg = parseConfig(process.env);
const db = database(cfg.DATABASE_URL);
const rollback = new Error("rollback");
try {
  await db.$transaction(
    async (tx) => {
      const auth = accounts(tx, cfg);
      const app = createApp(
        pino({ level: "silent" }),
        async () => true,
        routes(auth, async () => 0),
      );
      const id = randomUUID(),
        email = id + "@example.com";
      const owner = await auth.authenticate({
        email: process.env.ADMIN_EMAIL.trim().toLowerCase(),
        password: process.env.ADMIN_PASSWORD,
      });
      assert.equal(owner?.user.role, "ADMIN");
      const fan = await auth.verified(id, email, "Temporary fan", true);
      assert.equal(fan.user.role, "FAN");
      const post = (session, path, body) =>
        request(app)
          .post("/api/" + path)
          .set("Authorization", "Bearer " + session.token)
          .send(body);
      const credentials = {
        email: randomUUID() + "@example.com",
        password: randomUUID(),
      };
      const input = { ...credentials, name: "Password fan" };
      await request(app)
        .post("/api/auth/signup")
        .send({ ...input, role: "ADMIN" })
        .expect(400);
      const { body: local } = await request(app)
        .post("/api/auth/signup")
        .send(input)
        .expect(201);
      assert.equal(local.user.role, "FAN");
      await tx.$executeRawUnsafe("SAVEPOINT duplicate_email");
      await request(app).post("/api/auth/signup").send(input).expect(409);
      await tx.$executeRawUnsafe("ROLLBACK TO SAVEPOINT duplicate_email");
      const login = await request(app)
        .post("/api/auth/login")
        .send(credentials)
        .expect(200);
      assert.equal(login.body.user.id, local.user.id);
      await request(app).get("/api/auth/me").expect(401);
      await request(app).post("/api/matches/demo/simulate").expect(401);
      await post(local, "matches/demo/simulate", {}).expect(403);
      await post(owner, "matches/demo/simulate", {}).expect(202);
      const browser = request.agent(app);
      const web = await browser
        .post("/api/auth/login")
        .set("X-Krikbuzz-Session", "1")
        .send(credentials)
        .expect(200);
      assert.equal(web.body.token, undefined);
      assert.match(web.headers["set-cookie"][0], /HttpOnly/i);
      await browser.get("/api/auth/me").expect(401);
      await browser
        .get("/api/auth/me")
        .set("X-Krikbuzz-Session", "1")
        .expect(200);
      await browser
        .post("/api/auth/logout")
        .set("X-Krikbuzz-Session", "1")
        .expect(200);
      await browser
        .get("/api/auth/me")
        .set("X-Krikbuzz-Session", "1")
        .expect(401);
      await request(app)
        .post("/api/auth/login-request")
        .send({ ...credentials, password: randomUUID() })
        .expect(401);
      assert.equal((await auth.access(local.user.id)).adminRequested, false);
      await request(app)
        .post("/api/auth/login-request")
        .send(credentials)
        .expect(200);
      const inbox = await post(owner, "admin/members", { email: "" }).expect(
        200,
      );
      assert.ok(
        inbox.body.some(
          (u) => u.id === local.user.id && u.role === "FAN" && u.adminRequested,
        ),
      );
      await post(local, "auth/access", { requested: false }).expect(200);
      assert.equal((await auth.access(local.user.id)).adminRequested, false);
      const applicant = await request(app)
        .post("/api/auth/signup-request")
        .send({ ...input, email: randomUUID() + "@example.com" })
        .expect(201);
      assert.equal(applicant.body.user.role, "FAN");
      assert.equal(
        (await auth.access(applicant.body.user.id)).adminRequested,
        true,
      );
      const grant = { id, role: "ADMIN", expected: "FAN" };
      await post(fan, "admin/role", grant).expect(403);
      await post(fan, "admin/members", { email }).expect(403);
      await post(owner, "admin/role", { ...grant, role: "OWNER" }).expect(400);
      const pending = await post(owner, "admin/members", { email }).expect(200);
      assert.equal(pending.body[0].adminRequested, true);
      await post(owner, "admin/role", grant).expect(200);
      assert.equal((await auth.verified(id, email)).user.role, "ADMIN");
      assert.equal((await auth.access(id)).adminRequested, false);
      assert.equal(await auth.verified(randomUUID(), email), null);
      const revoke = { id, role: "FAN", expected: "ADMIN" };
      await post(fan, "matches/demo/simulate", {}).expect(202);
      await post(fan, "admin/members", { email }).expect(403);
      await post(fan, "admin/role", { ...grant, id: local.user.id }).expect(
        403,
      );
      await post(fan, "admin/role", revoke).expect(403);
      await post(fan, "admin/role", { ...revoke, id: owner.user.id }).expect(
        403,
      );
      await post(owner, "admin/role", revoke).expect(200);
      await post(fan, "matches/demo/simulate", {}).expect(403);
      await post(fan, "admin/members", { email }).expect(403);
      await post(fan, "auth/access", { requested: true }).expect(200);
      await post(owner, "admin/role", { ...grant, role: "FAN" }).expect(200);
      assert.equal((await auth.access(id)).adminRequested, false);
      throw rollback;
    },
    { timeout: 60000, maxWait: 10000 },
  );
} catch (error) {
  if (error !== rollback) {
    console.error("Role checks failed", error.code ?? error.name);
    process.exitCode = 1;
  } else
    console.log(
      "Role checks passed. Temporary account and role changes rolled back.",
    );
} finally {
  await db.$disconnect();
}
