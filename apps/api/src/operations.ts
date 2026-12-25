import type { Pool } from "pg";
import type { Router } from "express";
import type { accounts } from "./auth/service.js";
import type { gateway } from "./websocket/hub.js";
import type { Logger } from "pino";

export const stats = {
  deliveries: 0,
  tickMs: 0,
  transactionFailures: 0,
  settlementFailures: 0,
  moderationAccepted: 0,
  moderationBlocked: 0,
  moderationUnavailable: 0,
  pushFailures: 0,
  aiCalls: 0,
  aiTokens: 0,
  aiSuccesses: 0,
  aiFailovers: 0,
  aiUnavailable: 0,
  aiFailures: 0,
  aiLastMs: 0,
  replayRequests: 0,
  replayedBalls: 0,
  sequenceGaps: 0,
  duplicateSideEvents: 0,
  fanoutLastMs: 0,
  slowDisconnects: 0,
};
type Gateway = ReturnType<typeof gateway>;
export function heartbeat(
  pool: Pool,
  role: "worker" | "gateway",
  log: Logger,
  extra: () => Record<string, number | boolean>,
) {
  const id = role + "-" + (process.env.INSTANCE_ID || process.pid);
  let pending = false;
  async function write() {
    if (pending) return;
    pending = true;
    try {
      const data = {
        ...stats,
        aiFailurePercent: stats.aiCalls
          ? Math.round((1000 * stats.aiFailures) / stats.aiCalls) / 10
          : null,
        ...extra(),
      };
      await pool.query(
        `INSERT INTO "OperationalSample"(id,data,"updatedAt") VALUES ($1,$2,now())
 ON CONFLICT(id) DO UPDATE SET data=excluded.data,"updatedAt"=now()`,
        [id, data],
      );
    } catch {
      log.warn("Operations heartbeat failed");
    } finally {
      pending = false;
    }
  }
  void write();
  const timer = setInterval(write, 10000);
  return () => clearInterval(timer);
}
export function operations(
  router: Router,
  pool: Pool,
  auth: ReturnType<typeof accounts>,
  hub: () => Gateway,
) {
  router.get("/api/admin/operations", async (req, res) => {
    const user = await auth.current(req.get("authorization"));
    if (!user || user.role !== "ADMIN") {
      res.status(user ? 403 : 401).json({ error: "Administrator required" });
      return;
    }
    const {
      rows: [match],
    } = await pool.query(`SELECT "lastSeq"::float8 AS persisted,
 (SELECT count(*)::int FROM "Ball" WHERE "matchId"='demo' AND commentary IS NULL) AS "pendingCommentary",
 (SELECT count(*)::int FROM "OutboxEvent" WHERE "publishedAt" IS NULL AND payload->>'type'='ball') AS "pendingBalls",
 coalesce(p.seq,0)::float8 AS published, p.lag AS "publishLagMs"
 FROM "Match" LEFT JOIN LATERAL (
 SELECT b.seq,round(1000*extract(epoch FROM (o."publishedAt"-o."createdAt")))::int lag
 FROM "Ball" b JOIN "OutboxEvent" o ON o.id='demo:'||b.seq||':ball'
 WHERE b."matchId"='demo' AND o."publishedAt" IS NOT NULL ORDER BY b.seq DESC LIMIT 1) p ON true
 WHERE id='demo'`);
    const { rows: instances } = await pool.query(
      `SELECT id,data,extract(epoch FROM (now()-"updatedAt"))::int AS age FROM "OperationalSample" WHERE "updatedAt">now()-interval '1 day' ORDER BY id`,
    );
    res.json({
      match,
      activeHere: hub().active,
      redisReady: hub().ready,
      instances,
    });
  });
}
