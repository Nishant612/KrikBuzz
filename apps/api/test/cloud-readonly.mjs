// Read-only check against the local frontend proxy and configured database.
import pg from "pg";
import WS from "ws";
import assert from "node:assert/strict";
import { setTimeout as wait } from "node:timers/promises";
import { writeFileSync } from "node:fs";
const db = new pg.Client({
  connectionString: process.env.DATABASE_URL,
  connectionTimeoutMillis: 10000,
  query_timeout: 15000,
});
const peers = [];
let failures = 0,
  best = Infinity,
  offset = 0;
async function calibrate() {
  for (let i = 0; i < 6; i++) {
    const t = Date.now();
    const {
      rows: [r],
    } = await db.query(
      "select extract(epoch from clock_timestamp())*1000 as ms",
    );
    const end = Date.now();
    if (end - t < best) {
      best = end - t;
      offset = Number(r.ms) - (t + end) / 2;
    }
  }
}
try {
  await db.connect();
  await calibrate();
  const response = await fetch("http://localhost:5173/api/matches");
  const head = (await response.json()).matches[0].lastSeq;
  assert(Number.isSafeInteger(head) && head >= 4);
  for (let i = 0; i < 50; i++) {
    const ws = new WS(
        "ws://localhost:5173/ws?matchId=demo&sync=1&since=" + (head - 4),
      ),
      p = { ws, last: head - 4, sync: null, times: new Map() };
    peers.push(p);
    ws.on("message", (s) => {
      const e = JSON.parse(String(s));
      if (e.type === "synced" && p.last === e.through) p.sync = p.last;
      if (e.type === "ball") {
        if (e.seq !== p.last + 1) failures++;
        if (
          e.seq > head &&
          (!e.commentary || !["fallback", "ai"].includes(e.commentarySource))
        )
          failures++;
        p.last = e.seq;
        p.times.set(e.seq, Date.now());
      }
    });
    ws.on("error", () => failures++);
  }
  for (let i = 0; i < 90; i++) {
    await wait(1000);
    if (
      peers.every((p) => p.sync !== null) &&
      Math.min(...peers.map((p) => p.last)) >=
        Math.max(...peers.map((p) => p.sync)) + 20
    )
      break;
  }
  const start = Math.max(...peers.map((p) => p.sync)),
    end = start + 20;
  assert(
    peers.every((p) => p.sync >= head && p.last >= end),
    "Incomplete sample",
  );
  await calibrate();
  const { rows } = await db.query(
    'select seq,extract(epoch from "createdAt")*1000 as ms from "Ball" where "matchId"=$1 and seq>$2 and seq<=$3 order by seq',
    ["demo", start, end],
  );
  const gaps = rows.slice(1).map((r, i) => Number(r.ms) - Number(rows[i].ms));
  const lat = rows
    .flatMap((row) =>
      peers.map((p) => p.times.get(+row.seq) + offset - Number(row.ms)),
    )
    .sort((a, b) => a - b);
  assert.equal(lat.length, 1000);
  assert(lat.every(Number.isFinite));
  const result = {
    timestamp: new Date().toISOString(),
    startExclusive: start,
    endInclusive: end,
    clients: peers.length,
    sequenceErrors: failures,
    liveFrames: lat.length,
    clockRoundtripMs: best,
    estimatedP95Ms: Math.round(lat[949]),
    estimatedMaxMs: Math.ceil(lat.at(-1)),
    aboveOneSecond: lat.filter((t) => t > 1000).length,
    meanGapMs: Math.round(gaps.reduce((a, b) => a + b, 0) / gaps.length),
    maxGapMs: Math.ceil(Math.max(...gaps)),
    aboveThreeSeconds: gaps.filter((t) => t > 3000).length,
  };
  console.log(result);
  if (process.argv.includes("--report"))
    writeFileSync("docs/p0-live.json", JSON.stringify(result, null, 2) + "\n");
  assert.equal(failures, 0);
  assert(
    lat[0] >= -best / 2 && lat.at(-1) + best / 2 <= 1000,
    "Latency outside target or clock uncertainty too large",
  );
  assert.equal(result.aboveThreeSeconds, 0);
} finally {
  peers.forEach((p) => p.ws.terminate());
  await db.end();
}
