import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { setTimeout as wait } from "node:timers/promises";
import WebSocket from "ws";
import { once } from "node:events";
for (const key of ["DATABASE_URL", "DIRECT_URL", "REDIS_URL"])
  assert.equal(new URL(process.env[key]).hostname, "127.0.0.1");
const origin = "http://127.0.0.1:26880";
const env = {
  ...process.env,
  PORT: "26880",
  NODE_ENV: "production",
  RENDER_EXTERNAL_URL: origin,
  KB_ATOMIC_DELIVERY: "true",
  SIMULATOR_ENABLED: "true",
  GROQ_FREE_ENABLED: "false",
  LOG_LEVEL: "error",
};
delete env.CORS_ORIGIN;
const child = spawn(process.execPath, ["apps/api/dist/hosted.js"], {
  env,
  stdio: "inherit",
});
let ws;
try {
  for (let i = 0; i < 120; i++) {
    if (child.exitCode !== null) throw Error("host failed");
    if (
      await fetch(origin + "/api/ready")
        .then((r) => r.ok)
        .catch(() => false)
    )
      break;
    await wait(250);
  }
  assert.equal((await fetch(origin + "/api/ready")).status, 200);
  for (const path of [
    "/",
    "/scorecard",
    "/ask",
    "/chat",
    "/predict",
    "/insights",
  ])
    assert.match(await (await fetch(origin + path)).text(), /id="root"/);
  for (const path of ["/.env", "/api/unknown", "/package.json"])
    assert.equal((await fetch(origin + path)).status, 404);
  const snapshot = async () =>
    (await (await fetch(origin + "/api/matches")).json()).matches[0];
  const m = await snapshot();
  ws = new WebSocket(
    origin.replace("http", "ws") + "/ws?matchId=demo&since=" + m.lastSeq,
    { origin },
  );
  const next = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(Error("no live score")), 12000);
    ws.on("error", reject);
    ws.on("message", (data) => {
      const b = JSON.parse(String(data));
      if (b.type === "ball") {
        clearTimeout(timer);
        resolve(b);
      }
    });
  });
  assert(next.commentary);
  const current = await snapshot();
  assert.equal(current.lastSeq, next.seq);
  assert.equal(current.latest.commentary, next.commentary);
  console.log(
    "PASS production SPA routes, readiness, private files, WebSocket score and matching commentary",
  );
} finally {
  ws?.terminate();
  if (child.exitCode === null) {
    const done = once(child, "exit");
    child.kill();
    await done;
  }
}
