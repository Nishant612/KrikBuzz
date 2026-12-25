import { describe, it, expect } from "vitest";
import request from "supertest";
import { pino } from "pino";
import { createApp } from "../src/app.js";
import { parseConfig } from "../src/config.js";
import { ball, prediction } from "@krikbuzz/shared";

const app = (ok: boolean) =>
  createApp(pino({ level: "silent" }), async () => ok);
describe("public API", () => {
  it("returns exact health even during outages", async () => {
    const response = await request(app(false))
      .get("/api/health")
      .expect(200)
      .expect("Content-Type", /json/);
    expect(response.text).toBe('{"status":"ok"}');
    expect(response.headers["x-request-id"]).toBeTruthy();
  });
  it.each([true, false])("reports readiness %s", async (ok) => {
    await request(app(ok))
      .get("/api/ready")
      .expect(ok ? 200 : 503, { status: ok ? "ready" : "unavailable" });
  });
  it("returns JSON for unknown routes", async () => {
    await request(app(true))
      .get("/unknown")
      .expect(404, { error: "Not found" });
  });
});
const env = {
  DATABASE_URL: "postgres://localhost/db",
  DIRECT_URL: "postgres://localhost/db",
  REDIS_URL: "redis://localhost",
  JWT_SECRET: "a".repeat(32),
  JWT_EXPIRES_IN: "24h",
  CORS_ORIGIN: "http://localhost:5173",
};
it("accepts local settings", () => expect(parseConfig(env).PORT).toBe(4000));
it.each([
  "PORT",
  "DATABASE_URL",
  "REDIS_URL",
  "JWT_SECRET",
  "JWT_EXPIRES_IN",
  "CORS_ORIGIN",
  "LOG_LEVEL",
  "DIRECT_URL",
])("rejects bad %s without exposing values", (key) => {
  expect(() => parseConfig({ ...env, [key]: "private-value" })).toThrow(
    "Invalid configuration fields " + key,
  );
});
it("guards wire formats", () => {
  expect(ball.safeParse({ type: "ball", seq: 1.1 }).success).toBe(false);
  expect(
    prediction.safeParse({ innings: 1, over: 5, bucket: "6-10" }).success,
  ).toBe(true);
});
import { generateVAPIDKeys } from "web-push";
it("accepts a matching VAPID pair and rejects incomplete, mismatched or unsafe configurations", () => {
  const { publicKey, privateKey } = generateVAPIDKeys();
  const valid = {
    ...env,
    VAPID_SUBJECT: "mailto:notify@example.org",
    VAPID_PRIVATE_KEY: privateKey,
    VAPID_PUBLIC_KEY: publicKey,
  };
  expect(parseConfig(valid).VAPID_PUBLIC_KEY).toBe(publicKey);
  for (const bad of [
    { VAPID_PRIVATE_KEY: "" },
    { VAPID_PUBLIC_KEY: generateVAPIDKeys().publicKey },
    { VAPID_SUBJECT: "http://localhost" },
  ]) {
    expect(() => parseConfig({ ...valid, ...bad })).toThrow(
      "Invalid VAPID configuration",
    );
  }
});
