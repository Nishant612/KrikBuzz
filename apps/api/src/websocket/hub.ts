import type { Committed } from "../cricket/atomic.js";
import { stats } from "../operations.js";
import { sideEvent } from "@krikbuzz/shared";
import type { Server } from "node:http";
import type { Logger } from "pino";
import pg from "pg";
import { WebSocketServer, WebSocket } from "ws";
import type { Config } from "../config.js";
import { history, replay } from "./replay.js";
import { relay } from "./relay.js";

export function gateway(server: Server, config: Config, log: Logger) {
  const pool = new pg.Pool({
    connectionString: config.DATABASE_URL,
    max: 6,
    connectionTimeoutMillis: 8000,
    statement_timeout: 3000,
  });
  pool.on("error", () => log.warn("Replay connection unavailable"));
  const wss = new WebSocketServer({
    noServer: true,
    maxPayload: 1024,
    perMessageDeflate: false,
  });
  const match = config.SIMULATOR_MATCH_ID;
  const channel =
    "krikbuzz:" + new URL(config.DATABASE_URL).pathname + ":" + match;
  const peers = new Map<WebSocket, ReturnType<typeof replay>>();
  const waiting = new Set<WebSocket>();
  const committed = new Map<number, string[]>();
  const source = history(pool, match, committed);
  let reading = false,
    dirty = false,
    closed = false;
  const metrics = { connections: 0, reconciliations: 0, errors: 0 };
  async function reconcile() {
    if (closed || !peers.size) return;
    if (reading) {
      dirty = true;
      return;
    }
    reading = true;
    try {
      do {
        dirty = false;
        const head = await source.head();
        metrics.reconciliations++;
        for (const peer of peers.values()) peer.notify(head);
      } while (dirty && !closed);
    } catch {
      metrics.errors++;
      log.warn("Replay head unavailable");
    } finally {
      reading = false;
    }
  }
  const recent = new Set<string>();
  function auxiliary(message: string) {
    if (message.length > 32768) return;
    try {
      const value = JSON.parse(message);
      if (value.type === "ball" || value.type === "match_reset") return;
      const parsed = sideEvent.safeParse(value);
      if (parsed.success && recent.has(parsed.data.eventId))
        stats.duplicateSideEvents++;
      if (
        !parsed.success ||
        parsed.data.matchId !== match ||
        recent.has(parsed.data.eventId)
      )
        return;
      recent.add(parsed.data.eventId);
      // A replay must read the completed commentary from PostgreSQL.
      if (parsed.data.type === "commentary")
        committed.delete(parsed.data.ballSeq);
      if (recent.size > 2048) recent.delete(recent.values().next().value!);
      const frame = JSON.stringify(parsed.data);
      for (const socket of peers.keys())
        if (
          socket.readyState === WebSocket.OPEN &&
          socket.bufferedAmount < 262144
        )
          socket.send(frame);
    } catch {
      metrics.errors++;
    }
  }
  const bus = relay(
    pool,
    config.REDIS_URL,
    channel,
    log,
    () => void reconcile(),
    auxiliary,
  );
  const check = setInterval(() => void reconcile(), 350);
  const heartbeat = setInterval(() => {
    for (const socket of peers.keys()) {
      if (waiting.has(socket) || socket.readyState !== WebSocket.OPEN) {
        socket.terminate();
        continue;
      }
      waiting.add(socket);
      socket.ping();
    }
  }, 15000);
  server.on("upgrade", (req, socket, head) => {
    socket.on("error", () => socket.destroy());
    function reject(code: number) {
      socket.end(
        "HTTP/1.1 " +
          code +
          " Rejected\r\nConnection: close\r\nContent-Length: 0\r\n\r\n",
      );
    }
    if (closed || peers.size >= 10000) return reject(503);
    let url: URL;
    try {
      url = new URL(req.url ?? "", "http://localhost");
    } catch {
      return reject(400);
    }
    if (url.pathname !== "/ws") return reject(404);
    const query = url.searchParams,
      since = query.get("since") ?? "0";
    if (
      query.getAll("matchId").length !== 1 ||
      query.getAll("since").length > 1 ||
      !/^\d+$/.test(since) ||
      !Number.isSafeInteger(Number(since))
    )
      return reject(400);
    if (query.get("matchId") !== match) return reject(404);
    wss.handleUpgrade(req, socket, head, (ws) => {
      const peer = replay(ws, Number(since), source);
      peers.set(ws, peer);
      metrics.connections++;
      ws.on("error", () => ws.terminate());
      ws.on("pong", () => waiting.delete(ws));
      ws.on("message", () => ws.close(1008, "Read-only feed"));
      ws.once("close", () => {
        waiting.delete(ws);
        peers.delete(ws);
      });
      void peer.start().then(() => {
        if (query.get("sync") === "1" && ws.readyState === WebSocket.OPEN)
          ws.send(JSON.stringify({ type: "synced", through: peer.cursor }));
      });
    });
  });
  return {
    publish({ ball, reset }: Committed) {
      const frames = reset
        ? [JSON.stringify(reset), JSON.stringify(ball)]
        : [JSON.stringify(ball)];
      committed.set(ball.seq, frames);
      if (committed.size > 128)
        committed.delete(committed.keys().next().value!);
      for (const peer of peers.values()) peer.notify(ball.seq);
    },
    metrics,
    relay: bus.metrics,
    get ready() {
      return !closed && bus.ready;
    },
    get active() {
      return peers.size;
    },
    async close() {
      closed = true;
      clearInterval(check);
      clearInterval(heartbeat);
      bus.close();
      const draining = [...peers.keys()];
      const done = Promise.all(
        draining.map(
          (socket) =>
            new Promise<void>((resolve) => {
              socket.once("close", () => resolve());
              socket.close(1012, "Service restart");
            }),
        ),
      );
      const force = setTimeout(() => {
        for (const socket of draining) socket.terminate();
      }, 1500);
      await done;
      clearTimeout(force);
      wss.close();
      await pool.end();
    },
  };
}
