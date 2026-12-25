import { openDB } from "idb";
import type { Ball, Match } from "./data";
import type { QueryClient } from "@tanstack/react-query";
type Snapshot = { match: Match; balls: Ball[]; updated: number };
const key = (import.meta.env.VITE_API_URL || location.origin) + "/demo";
const connect = () =>
  openDB("krikbuzz-public", 1, {
    upgrade(db) {
      db.createObjectStore("snapshots");
    },
  });
export async function restore(client: QueryClient) {
  try {
    const db = await connect();
    const saved: Snapshot | undefined = await db.get("snapshots", key);
    db.close();
    if (
      !client.getQueryData(["match"]) &&
      saved?.match?.innings?.length &&
      Number.isSafeInteger(saved.match.lastSeq) &&
      Array.isArray(saved.balls)
    ) {
      client.setQueryData(["match"], saved.match, { updatedAt: saved.updated });
      client.setQueryData(["balls", saved.match.cycle], saved.balls, {
        updatedAt: saved.updated,
      });
    }
  } catch {
    /* Online access remains usable when storage is unavailable. */
  }
}
export async function persist(match: Match, balls: Ball[], updated: number) {
  const db = await connect();
  try {
    const tx = db.transaction("snapshots", "readwrite");
    const old: Snapshot | undefined = await tx.store.get(key);
    if (
      !old ||
      old.match.lastSeq < match.lastSeq ||
      (old.match.lastSeq === match.lastSeq && old.updated <= updated)
    ) {
      const snapshot: Snapshot = {
        match,
        balls: balls.filter(
          (b) => b.cycle === match.cycle && b.seq <= match.lastSeq,
        ),
        updated,
      };
      await tx.store.put(snapshot, key);
    }
    await tx.done;
  } finally {
    db.close();
  }
}
