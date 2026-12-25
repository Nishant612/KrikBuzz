import { stats } from "./operations.js";
import type { Router } from "express";
import type { Pool } from "pg";
import type { Logger } from "pino";
import { ECDH } from "node:crypto";
import { z } from "zod";
import { sendNotification, type PushSubscription } from "web-push";
import type { Config } from "./config.js";
import type { accounts } from "./auth/service.js";

const endpoint = z
  .string()
  .max(1800)
  .refine((value) => {
    try {
      const u = new URL(value);
      return (
        u.protocol === "https:" &&
        !u.username &&
        !u.password &&
        !u.port &&
        !u.hash &&
        u.pathname.length > 1 &&
        u.href === value &&
        ([
          "fcm.googleapis.com",
          "updates.push.services.mozilla.com",
          "web.push.apple.com",
        ].includes(u.hostname) ||
          /^[a-z0-9-]+\.notify\.windows\.com$/.test(u.hostname))
      );
    } catch {
      return false;
    }
  });
const key = z
  .string()
  .regex(/^[\w-]{87}$/)
  .refine((v) => {
    try {
      return (
        ECDH.convertKey(
          Buffer.from(v, "base64url"),
          "prime256v1",
          undefined,
          "base64url",
          "uncompressed",
        ) === v
      );
    } catch {
      return false;
    }
  });
const subscription = z.strictObject({
  endpoint,
  keys: z.strictObject({ p256dh: key, auth: z.string().regex(/^[\w-]{22}$/) }),
});
const path = "/api/matches/demo/push";
export function attachPush(
  router: Router,
  pool: Pool,
  auth: ReturnType<typeof accounts>,
  config: Config,
) {
  router.get(path, (_req, res) => {
    res.json({ publicKey: config.VAPID_PUBLIC_KEY || null });
  });
  router.post(path, async (req, res) => {
    const user = await auth.current(req.get("authorization"));
    if (!user) {
      res.status(401).json({ error: "Sign in to manage alerts." });
      return;
    }
    const query = z
      .strictObject({ endpoint, action: z.enum(["remove", "status"]) })
      .safeParse(req.body);
    if (query.success) {
      const { action, endpoint } = query.data;
      const r = await pool.query(
        (action === "remove" ? "DELETE FROM" : "SELECT 1 FROM") +
          ' "PushSubscription" WHERE endpoint=$1 AND "userId"=$2',
        [endpoint, user.id],
      );
      res.json({ enabled: action === "status" && !!r.rowCount });
      return;
    }
    if (!config.VAPID_PUBLIC_KEY) {
      res.status(503).json({ error: "Alerts are not configured." });
      return;
    }
    const input = subscription.safeParse(req.body);
    if (!input.success) {
      res
        .status(400)
        .json({ error: "Unsupported push service or invalid subscription." });
      return;
    }
    const result = await pool.query(
      `INSERT INTO "PushSubscription"(endpoint,"userId",keys,"afterSeq")
SELECT $1,$2,$3,"lastSeq" FROM "Match" WHERE id='demo'
ON CONFLICT(endpoint) DO UPDATE SET keys=excluded.keys WHERE "PushSubscription"."userId"=excluded."userId"`,
      [input.data.endpoint, user.id, input.data.keys],
    );
    if (!result.rowCount) {
      res.status(409).json({
        error:
          "This browser has alerts for another account. Disable them there first.",
      });
      return;
    }
    res.json({ enabled: true });
  });
}
type Send = (
  sub: PushSubscription,
  body: string,
  topic: string,
) => Promise<unknown>;
export function transport(config: Config): Send {
  return (sub, body, topic) =>
    sendNotification(sub, body, {
      TTL: 60,
      timeout: 5000,
      urgency: "high",
      topic,
      vapidDetails: {
        publicKey: config.VAPID_PUBLIC_KEY,
        privateKey: config.VAPID_PRIVATE_KEY,
        subject: config.VAPID_SUBJECT,
      },
    });
}
// Persist fan-out from committed wickets only. The worker can reconstruct missed jobs
// after restart. Old wickets expire instead of sending stale notifications.
export async function pushBatch(pool: Pool, send: Send) {
  await pool.query(`INSERT INTO "PushJob"(endpoint,"matchId",seq)
SELECT s.endpoint,b."matchId",b.seq FROM "Ball" b JOIN "PushSubscription" s ON b.seq>s."afterSeq"
WHERE b."matchId"='demo' AND b.outcome->>'wicket'='true' AND b."createdAt">now()-interval '2 minutes'
ON CONFLICT DO NOTHING`);
  const { rows } = await pool.query(`WITH picked AS (
 SELECT j.endpoint,j.seq,j."matchId",s.keys,b.outcome FROM "PushJob" j
 JOIN "PushSubscription" s USING(endpoint) JOIN "Ball" b USING("matchId",seq)
 WHERE j."finishedAt" IS NULL AND j.attempts<3 AND j."nextTry"<=now()
 AND b."createdAt">now()-interval '2 minutes' ORDER BY j."nextTry" LIMIT 8 FOR UPDATE OF j SKIP LOCKED)
 UPDATE "PushJob" j SET attempts=j.attempts+1,"nextTry"=now()+interval '30 seconds'
 FROM picked p WHERE (j.endpoint,j."matchId",j.seq)=(p.endpoint,p."matchId",p.seq)
 RETURNING j.endpoint,j.seq,j.attempts,p.keys,p.outcome`);
  await Promise.all(
    rows.map(async (r) => {
      const b = r.outcome,
        id = "demo-" + r.seq;
      const sub = subscription.safeParse({
        endpoint: r.endpoint,
        keys: r.keys,
      });
      let retry = false;
      try {
        if (sub.success)
          await send(
            sub.data,
            JSON.stringify({
              type: "wicket",
              matchId: "demo",
              seq: b.seq,
              cycle: b.cycle,
              body:
                b.bowler.name +
                " bowls " +
                b.batter.name +
                ". " +
                b.score +
                "/" +
                b.wickets +
                " · Innings " +
                b.innings,
            }),
            id,
          );
      } catch (e) {
        stats.pushFailures++;
        const code = (e as { statusCode?: number })?.statusCode;
        if (code === 404 || code === 410) {
          await pool.query(
            'DELETE FROM "PushSubscription" WHERE endpoint=$1 AND keys=$2 AND "afterSeq"<$3',
            [r.endpoint, r.keys, r.seq],
          );
          return;
        }
        retry =
          r.attempts < 3 &&
          (!code || code >= 500 || code === 429 || code === 408);
      }
      await pool.query(
        `UPDATE "PushJob" SET "finishedAt"=CASE WHEN $4 THEN NULL ELSE now() END,
"nextTry"=now()+interval '2 seconds'*attempts WHERE endpoint=$1 AND "matchId"='demo' AND seq=$2 AND attempts=$3`,
        [r.endpoint, r.seq, r.attempts, retry],
      );
    }),
  );
  return rows.length;
}
export function startPush(pool: Pool, config: Config, log: Logger) {
  let closed = false,
    timer: NodeJS.Timeout | undefined,
    active: Promise<void> | undefined;
  const send = transport(config);
  let cleanAt = 0;
  async function run() {
    let delay = 1000;
    try {
      if (Date.now() >= cleanAt) {
        await pool.query(
          `DELETE FROM "PushJob" WHERE "nextTry"<now()-interval '1 day'`,
        );
        cleanAt = Date.now() + 3600000;
      }
      if ((await pushBatch(pool, send)) === 8) delay = 50;
    } catch {
      log.warn("Push queue unavailable");
    }
    if (!closed)
      timer = setTimeout(() => {
        active = run();
      }, delay);
  }
  if (config.VAPID_PUBLIC_KEY) active = run();
  return {
    async close() {
      closed = true;
      clearTimeout(timer);
      await active;
    },
  };
}
