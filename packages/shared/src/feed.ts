import { ball } from "./index.js";
import type { z } from "zod";
type Delivery = z.infer<typeof ball>;
type Snapshot = { seq: number; ball: Delivery };
type Status = "connecting" | "live" | "reconnecting" | "offline" | "stopped";
export function sequenceAction(cursor: number, seq: number) {
  return seq <= cursor ? "duplicate" : seq === cursor + 1 ? "apply" : "gap";
}

// The score on the last applied delivery and its cursor share one record.
// Separate tabs may commit concurrently; never move the durable checkpoint backwards.
async function checkpoint(
  key: string,
  value?: Snapshot | null,
): Promise<Snapshot | undefined> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("krikbuzz-feed", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("scores");
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);
  });
  try {
    return await new Promise<Snapshot | undefined>((resolve, reject) => {
      const tx = db.transaction(
        "scores",
        value !== undefined ? "readwrite" : "readonly",
      );
      const store = tx.objectStore("scores");
      const read = store.get(key);
      let saved: Snapshot | undefined;
      read.onsuccess = () => {
        const current = read.result;
        if (
          current &&
          current.seq === current.ball?.seq &&
          ball.safeParse(current.ball).success
        )
          saved = current;
        if (value === null) store.delete(key);
        if (value && value.seq > (saved?.seq ?? 0)) store.put(value, key);
      };
      tx.oncomplete = () => resolve(saved);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}
export function connectFeed(
  endpoint: string,
  matchId: string,
  onScore: (delivery: Delivery) => void,
  onStatus: (status: Status) => void,
  onEvent?: (event: unknown) => void,
  snapshotSeq?: number,
) {
  let stopped = false,
    cursor = snapshotSeq ?? 0,
    attempt = 0,
    retry: ReturnType<typeof setTimeout> | undefined;
  let socket: WebSocket | undefined;
  const url = new URL(endpoint);
  url.searchParams.set("matchId", matchId);
  url.searchParams.delete("since");
  url.searchParams.set("sync", "1");
  const key = url.href;
  function schedule() {
    if (stopped) return;
    onStatus(navigator.onLine ? "reconnecting" : "offline");
    const backoff = Math.min(30000, 500 * 2 ** Math.min(6, attempt++));
    retry = setTimeout(() => void start(), backoff * (0.5 + Math.random() / 2));
  }
  async function start() {
    if (stopped) return;
    onStatus("connecting");
    try {
      const saved =
        snapshotSeq === undefined ? await checkpoint(key) : undefined;
      if (stopped) return;
      if (saved && saved.seq > cursor) {
        cursor = saved.seq;
        onScore(saved.ball);
      }
      url.searchParams.set("since", String(cursor));
      const ws = new WebSocket(url);
      socket = ws;
      let pending = Promise.resolve(),
        queued = 0,
        failed = false;
      function fail() {
        failed = true;
        ws.close();
      }
      ws.onmessage = ({ data }) => {
        if (failed || stopped) return;
        if (++queued > 2048) {
          fail();
          return;
        }
        pending = pending
          .then(async () => {
            if (stopped || failed) return;
            const event = JSON.parse(data);
            if (event.type === "synced") {
              if (cursor !== event.through) {
                fail();
                return;
              }
              attempt = 0;
              onStatus("live");
              return;
            }
            if (event.type !== "ball") {
              onEvent?.(event);
              return;
            }
            const next = ball.parse(event);
            const action = sequenceAction(cursor, next.seq);
            if (action === "duplicate") return;
            if (action === "gap") {
              fail();
              return;
            }
            if (snapshotSeq === undefined)
              await checkpoint(key, { seq: next.seq, ball: next });
            if (stopped) return;
            cursor = next.seq;
            attempt = 0;
            onScore(next);
          })
          .catch(fail)
          .finally(() => {
            queued--;
          });
      };
      ws.onclose = (event) => {
        void pending.then(async () => {
          if (event.code === 1008 && !stopped) {
            cursor = 0;
            await checkpoint(key, null).catch(() => {});
          }
          schedule();
        });
      };
      ws.onerror = () => ws.close();
    } catch {
      schedule();
    }
  }
  void start();
  return () => {
    stopped = true;
    clearTimeout(retry);
    socket?.close();
    onStatus("stopped");
  };
}
