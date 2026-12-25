import { createClient } from "redis";
import type { Pool } from "pg";
import type { Logger } from "pino";
import { randomUUID } from "node:crypto";

export function relay(
  pool: Pool,
  url: string,
  channel: string,
  log: Logger,
  onWake: () => void,
  onSide: (message: string) => void,
) {
  const pub = createClient({
    url,
    disableOfflineQueue: true,
    socket: { connectTimeout: 1500 },
  });
  const sub = pub.duplicate();
  let subscribed = false;
  let stopped = false,
    timer: NodeJS.Timeout | undefined;
  const metrics = { published: 0, signals: 0, errors: 0 };
  function warn() {
    if (metrics.errors++ % 20 === 0)
      log.warn("Realtime relay unavailable; retrying");
  }
  for (const client of [pub, sub]) client.on("error", warn);
  sub.on("ready", onWake);
  void sub
    .connect()
    .then(() =>
      sub.subscribe(channel, (message) => {
        onSide(message);
        metrics.signals++;
        onWake();
      }),
    )
    .then(() => {
      subscribed = true;
    })
    .catch(warn);
  void pub.connect().catch(warn);

  async function dispatch() {
    let wait = 60;
    try {
      if (!pub.isReady) return;
      const claim = randomUUID();
      // Short, expiring claims allow another process to retry after a crash.
      const { rows } = await pool.query(
        `WITH picked AS (
 SELECT id FROM "OutboxEvent" WHERE "publishedAt" IS NULL AND ("leaseUntil" IS NULL OR "leaseUntil"<now())
 AND payload->>'type' IN ('ball','match_reset','commentary','chat','prediction_open','prediction_locked','leaderboard_update','innings_summary','error')
 ORDER BY "createdAt",id LIMIT 64 FOR UPDATE SKIP LOCKED)
 UPDATE "OutboxEvent" e SET "leaseUntil"=now()+interval '5 seconds',"leaseId"=$1
 FROM picked WHERE picked.id=e.id RETURNING e.id,e.payload`,
        [claim],
      );
      if (!rows.length) return;
      await Promise.all(
        rows.map(({ id, payload }) =>
          pub
            .withCommandOptions({ abortSignal: AbortSignal.timeout(1500) })
            .publish(channel, JSON.stringify({ ...payload, eventId: id })),
        ),
      );
      await pool.query(
        `UPDATE "OutboxEvent" SET "publishedAt"=now(),"leaseId"=NULL,"leaseUntil"=NULL WHERE "leaseId"=$1 AND id=ANY($2::text[])`,
        [claim, rows.map((row) => row.id)],
      );
      metrics.published += rows.length;
      if (rows.length === 64) wait = 0;
    } catch {
      warn();
      wait = 500;
    } finally {
      if (!stopped) timer = setTimeout(dispatch, wait);
    }
  }
  void dispatch();
  return {
    metrics,
    get ready() {
      return !stopped && subscribed && pub.isReady && sub.isReady;
    },
    close() {
      stopped = true;
      clearTimeout(timer);
      for (const client of [pub, sub]) if (client.isOpen) client.destroy();
    },
  };
}
