import { stats } from "../operations.js";
import type { Pool } from "pg";
import { WebSocket } from "ws";
import { setTimeout as delay } from "node:timers/promises";

type Batch = { seq: number; frames: string[] }[];
export function history(
  pool: Pool,
  match: string,
  recent = new Map<number, string[]>(),
) {
  const inFlight = new Map<string, Promise<Batch>>();
  async function head() {
    const { rows } = await pool.query(
      'SELECT "lastSeq" FROM "Match" WHERE id=$1',
      [match],
    );
    const value = Number(rows[0]?.lastSeq);
    if (!Number.isSafeInteger(value)) throw Error("Missing match");
    return value;
  }
  async function read(after: number, until: number): Promise<Batch> {
    const { rows } = await pool.query(
      `SELECT b.seq,b.outcome || jsonb_strip_nulls(jsonb_build_object('commentary',b.commentary,'commentarySource',b."commentarySource")) AS outcome,r.payload AS reset FROM "Ball" b
 LEFT JOIN "OutboxEvent" r ON r.id=b."matchId"||':'||b.seq::text||':match_reset'
 WHERE b."matchId"=$1 AND b.seq>$2 AND b.seq<=$3 ORDER BY b.seq LIMIT 128`,
      [match, after, until],
    );
    return rows.map(({ seq, outcome, reset }) => {
      if (outcome.seq !== Number(seq) || outcome.type !== "ball")
        throw Error("Invalid persisted ball");
      return {
        seq: Number(seq),
        frames: reset
          ? [JSON.stringify(reset), JSON.stringify(outcome)]
          : [JSON.stringify(outcome)],
      };
    });
  }
  return {
    head,
    page(after: number, target: number) {
      const frames = recent.get(after + 1);
      if (frames && after < target)
        return Promise.resolve([{ seq: after + 1, frames }]);
      const until = Math.min(after + 128, target),
        key = after + ":" + until;
      let pending = inFlight.get(key);
      if (!pending) {
        pending = read(after, until).finally(() => inFlight.delete(key));
        inFlight.set(key, pending);
      }
      return pending;
    },
  };
}

export function replay(
  socket: WebSocket,
  since: number,
  source: ReturnType<typeof history>,
) {
  let cursor = since,
    target = since,
    busy = false,
    initialBoundary = 0,
    initialized = false;
  const live = () => socket.readyState === WebSocket.OPEN;
  function fail() {
    if (live()) socket.close(1013, "Reconnect from last applied sequence");
  }
  async function pump() {
    if (busy || !initialized || !live()) return;
    busy = true;
    try {
      while (live() && cursor < target) {
        const started = performance.now();
        const page = await source.page(cursor, target);
        if (!page.length) {
          stats.sequenceGaps++;
          throw Error("Missing delivery");
        }
        for (const { seq, frames } of page) {
          if (seq !== cursor + 1) {
            stats.sequenceGaps++;
            throw Error("Sequence gap");
          }
          for (const frame of frames) {
            // Pause only this peer. A stalled reader must never grow an unbounded buffer.
            for (
              let retry = 0;
              live() && socket.bufferedAmount > 262144;
              retry++
            ) {
              if (retry >= 100) {
                stats.slowDisconnects++;
                return fail();
              }
              await delay(20);
            }
            if (!live()) return;
            socket.send(frame);
          }
          if (seq <= initialBoundary) stats.replayedBalls++;
          else stats.fanoutLastMs = Math.round(performance.now() - started);
          cursor = seq;
        }
      }
    } catch {
      fail();
    } finally {
      busy = false;
    }
  }
  return {
    async start() {
      try {
        const boundary = await source.head();
        if (since > boundary) {
          if (live()) socket.close(1008, "Cursor ahead of match");
          return;
        }
        initialBoundary = boundary;
        if (boundary > since) stats.replayRequests++;
        initialized = true;
        target = Math.max(target, boundary);
        await pump();
      } catch {
        fail();
      }
    },
    // One high-water mark compresses concurrent notifications while SQL or sends wait.
    notify(seq: number) {
      if (seq > target) {
        target = seq;
        void pump();
      }
    },
    get cursor() {
      return cursor;
    },
  };
}
