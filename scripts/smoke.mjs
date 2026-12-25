import { spawn } from "node:child_process";
import assert from "node:assert/strict";
import { setTimeout as wait } from "node:timers/promises";
import { createServer } from "node:net";
import { once } from "node:events";

const probe = createServer().listen(0, "127.0.0.1");
await once(probe, "listening");
const { port } = probe.address();
await new Promise((resolve) => probe.close(resolve));
const child = spawn(
  process.execPath,
  ["--env-file=.env", "apps/api/dist/server.js"],
  {
    env: { ...process.env, PORT: String(port) },
    stdio: "inherit",
  },
);
try {
  const url = "http://127.0.0.1:" + port + "/api/";
  let response;
  for (let i = 0; i < 80 && child.exitCode === null; i++) {
    response = await fetch(url + "health").catch(() => null);
    if (response) break;
    await wait(150);
  }
  assert.equal(response?.status, 200);
  assert.equal(await response.text(), '{"status":"ok"}');
  let ready;
  for (let attempt = 0; attempt < 60; attempt++) {
    ready = await fetch(url + "ready", {
      signal: AbortSignal.timeout(8000),
    });
    if (ready.status !== 503) break;
    await wait(200);
  }
  assert.equal(ready.status, 200);
  assert.deepEqual(await ready.json(), { status: "ready" });
  console.log("HTTP smoke checks passed");
} finally {
  child.kill();
}
