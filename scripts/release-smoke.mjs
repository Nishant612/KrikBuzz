import assert from "node:assert/strict";
import { setTimeout as wait } from "node:timers/promises";
const base = new URL(process.argv[2] || "http://127.0.0.1:8090");
const local = ["localhost", "127.0.0.1"].includes(base.hostname);
assert(
  (local || base.protocol === "https:") &&
    !base.username &&
    !base.password &&
    base.pathname === "/" &&
    !base.search &&
    !base.hash,
);
async function get(path, status = 200, options = {}) {
  const response = await fetch(new URL(path, base), {
    ...options,
    redirect: "error",
    signal: AbortSignal.timeout(10000),
  });
  assert.equal(response.status, status, path + " HTTP " + response.status);
  return response;
}
const json = async (path) => (await get(path)).json();
assert.equal(await (await get("/api/health")).text(), '{"status":"ok"}');
assert.deepEqual(await json("/api/ready"), { status: "ready" });
assert((await (await get("/scorecard")).text()).includes('id="root"'));
assert.equal((await json("/manifest.webmanifest")).display, "standalone");
assert(
  (await get("/sw.js")).headers.get("content-type")?.includes("javascript"),
);
await get("/api/admin/operations", 401);
await get("/api/matches/demo/simulate", 401, { method: "POST" });
const prefix = "/api/matches/demo/";
for (const resource of ["leaderboard", "summaries", "chat", "push"])
  await get(prefix + resource);
const head = async () =>
  (await json("/api/matches")).matches.find((m) => m.id === "demo").lastSeq;
const initial = await head();
assert(initial > 0);
const sockets = [];
async function stream(since, amount) {
  const url = new URL("/ws?matchId=demo&sync=1&since=" + since, base);
  url.protocol = base.protocol === "https:" ? "wss:" : "ws:";
  const ws = new WebSocket(url);
  sockets.push(ws);
  const balls = [];
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(Error("Delivery timeout")), 20000);
    ws.onerror = () => reject(Error("WebSocket failed"));
    ws.onmessage = ({ data }) => {
      try {
        const e = JSON.parse(data);
        if (e.type !== "ball") return;
        assert.equal(e.seq, since + balls.length + 1);
        balls.push(e);
        if (balls.length === amount) {
          clearTimeout(timeout);
          ws.close();
          resolve(balls);
        }
      } catch (error) {
        reject(error);
      }
    };
  });
}
try {
  const [a, b] = await Promise.all([stream(initial, 2), stream(initial, 2)]);
  assert.deepEqual(a, b);
  const cursor = a.at(-1).seq;
  const deadline = Date.now() + 15000;
  while ((await head()) < cursor + 2) {
    assert(Date.now() < deadline, "Simulator stalled");
    await wait(250);
  }
  const replay = await stream(cursor, 3);
  const history = await json(prefix + "balls?since=" + cursor);
  for (const [i, ball] of replay.entries())
    for (const [key, value] of Object.entries(ball))
      assert.deepEqual(history.balls[i][key], value);
  console.log(
    "PASS shell, health, readiness, public routes, admin denial, synchronized sockets and ordered replay",
    initial,
    replay.at(-1).seq,
  );
  if (local && process.env.RELEASE_ADMIN_PASSWORD) {
    const fan = await (
      await get("/api/auth/signup", 201, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: "Release Fan",
          email: crypto.randomUUID() + "@example.test",
          password: crypto.randomUUID(),
        }),
      })
    ).json();
    await get("/api/admin/operations", 403, {
      headers: { Authorization: "Bearer " + fan.token },
    });
    const res = await get("/api/auth/login", 200, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: process.env.RELEASE_ADMIN_EMAIL,
        password: process.env.RELEASE_ADMIN_PASSWORD,
      }),
    });
    const token = (await res.json()).token;
    const metrics = await (
      await get("/api/admin/operations", 200, {
        headers: { Authorization: "Bearer " + token },
      })
    ).json();
    assert(metrics.match.persisted >= cursor && metrics.match.published > 0);
    for (const id of ["gateway-a", "gateway-b", "worker-jobs"])
      assert(
        metrics.instances.some((s) => s.id === id && s.age <= 30),
        "Missing heartbeat " + id,
      );
    const ball = (await json(prefix + "balls?since=" + initial)).balls[0];
    assert(
      ball.commentary && ["ai", "fallback"].includes(ball.commentarySource),
    );
    console.log(
      "PASS fan denied, authenticated operations, two gateway heartbeats, worker and commentary",
    );
  }
} finally {
  for (const ws of sockets) ws.close();
}
