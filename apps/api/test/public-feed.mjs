// Run only against a service you own. No credentials or writes.
import { WebSocket } from "ws";
import assert from "node:assert/strict";
import { setTimeout as wait } from "node:timers/promises";
const base = new URL(process.argv[2]);
assert(
  base.protocol === "https:" ||
    ["localhost", "127.0.0.1"].includes(base.hostname),
);
async function get(path) {
  const res = await fetch(new URL(path, base), {
    signal: AbortSignal.timeout(20000),
  });
  assert.equal(res.status, 200);
  return res.json();
}
assert.deepEqual(await get("/api/health"), { status: "ok" });
const match = (await get("/api/matches")).matches.find((m) => m.id === "demo");
assert(Number.isSafeInteger(match.lastSeq));
const peers = Array.from({ length: 50 }, () => ({
  seq: match.lastSeq,
  ready: false,
  received: new Map(),
}));
let failure;
const url = new URL("/ws", base);
url.protocol = base.protocol === "https:" ? "wss:" : "ws:";
function open(p) {
  const socket = new WebSocket(
    url.href + "?matchId=demo&sync=1&since=" + p.seq,
  );
  p.socket = socket;
  p.ready = false;
  socket.on("error", (e) => {
    failure = e;
  });
  socket.on("close", () => {
    if (p.socket === socket) failure = Error("Unexpected disconnect");
  });
  socket.on("message", (raw) => {
    if (p.socket !== socket) return;
    const e = JSON.parse(raw);
    if (e.type === "synced") p.ready = true;
    if (e.type !== "ball") return;
    if (e.seq !== p.seq + 1) failure = Error("Gap or duplicate at " + e.seq);
    p.seq = e.seq;
    p.received.set(e.seq, performance.now());
  });
}
async function until(check) {
  const end = Date.now() + 45000;
  while (!check()) {
    if (failure) throw failure;
    if (Date.now() > end) throw Error("Feed timeout");
    await wait(20);
  }
  if (failure) throw failure;
}
function close(p) {
  const ws = p.socket;
  p.socket = null;
  ws?.terminate();
}
try {
  peers.forEach(open);
  await until(() => peers.every((p) => p.ready));
  const start = Math.max(...peers.map((p) => p.seq)) + 1;
  await until(() => peers.every((p) => p.seq >= start + 9));
  const spreads = [];
  for (let seq = start; seq < start + 10; seq++) {
    const times = peers.map((p) => p.received.get(seq));
    spreads.push(Math.max(...times) - Math.min(...times));
  }
  const p = peers[0];
  close(p);
  const cursor = p.seq;
  await until(() => peers[1].seq >= cursor + 3);
  open(p);
  await until(() => p.ready && p.seq >= cursor + 3);
  const { balls } = await get("/api/matches/demo/balls?since=" + cursor);
  assert.deepEqual(
    balls.slice(0, 3).map((b) => b.seq),
    [cursor + 1, cursor + 2, cursor + 3],
  );
  console.log({
    clients: 50,
    liveFrames: 500,
    replayed: 3,
    maxFanSpreadMs: Math.ceil(Math.max(...spreads)),
  });
  assert(Math.max(...spreads) < 1000, "Fan arrival spread exceeded one second");
  console.log(
    "PASS ordered live feed and reconnect. Arrival spread excludes shared network delay.",
  );
} finally {
  peers.forEach(close);
}
