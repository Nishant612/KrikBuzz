import type { Router } from "express";
import type { Pool } from "pg";
import type { accounts } from "./auth/service.js";
import { z } from "zod";
const match = z.object({
  id: z.string(),
  name: z.string(),
  status: z.string(),
  venue: z.string().nullish(),
  score: z
    .array(
      z.object({
        r: z.number(),
        w: z.number(),
        o: z.number(),
        inning: z.string(),
      }),
    )
    .nullish(),
});
export function feed(request = fetch) {
  let next = 0,
    updated = 0,
    matches: z.infer<typeof match>[] = [];
  return async (key: string) => {
    if (Date.now() >= next) {
      next = Date.now() + 16 * 60000;
      try {
        const res = await request(
          "https://api.cricapi.com/v1/currentMatches?offset=0&apikey=" +
            encodeURIComponent(key),
          { signal: AbortSignal.timeout(8000), redirect: "error" },
        );
        if (!res.ok) throw Error();
        const data = await res.json();
        if (data.status !== "success" || !Array.isArray(data.data))
          throw Error();
        matches = data.data.flatMap((x: unknown) => {
          const parsed = match.safeParse(x);
          return parsed.success ? [parsed.data] : [];
        });
        updated = Date.now();
      } catch {
        if (!updated) throw Error("Feed unavailable");
      }
    }
    if (!updated) throw Error("Feed unavailable");
    return { updated, matches };
  };
}
export function entitled(
  sub: {
    status: string;
    current_end: number;
    paid_count: number;
    plan_id: string;
  },
  plan: string,
) {
  return (
    sub.plan_id === plan &&
    sub.status === "active" &&
    sub.paid_count > 0 &&
    sub.current_end > Date.now() / 1000
  );
}
export function features(
  router: Router,
  pool: Pool,
  auth: ReturnType<typeof accounts>,
) {
  const scores = feed();
  router.get("/api/fixtures", async (_req, res) => {
    const key = process.env.CRICKETDATA_API_KEY;
    if (!key) {
      res.json({ configured: false });
      return;
    }
    try {
      res.json({ configured: true, ...(await scores(key)) });
    } catch {
      res
        .status(503)
        .json({
          error: "Scores unavailable. Check the data key or daily limit.",
        });
    }
  });
  const {
    RAZORPAY_KEY_ID: id,
    RAZORPAY_KEY_SECRET: secret,
    RAZORPAY_PLAN_ID: plan,
  } = process.env;
  const count = Number(process.env.RAZORPAY_TOTAL_COUNT || 12);
  const enabled = !!(
    id &&
    secret &&
    plan &&
    /^plan_[a-zA-Z0-9]+$/.test(plan) &&
    Number.isSafeInteger(count) &&
    count > 0
  );
  async function razor(path: string, body?: unknown) {
    const res = await fetch("https://api.razorpay.com/v1/" + path, {
      method: body ? "POST" : "GET",
      headers: {
        Authorization:
          "Basic " + Buffer.from(id + ":" + secret).toString("base64"),
        "Content-Type": "application/json",
      },
      body: body ? JSON.stringify(body) : null,
      redirect: "error",
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) throw Error("Billing request failed");
    return res.json();
  }
  router.get("/api/plan", async (_req, res) => {
    if (!enabled) {
      res.json({ enabled: false });
      return;
    }
    try {
      const p = await razor("plans/" + plan);
      res.json({
        enabled: true,
        amount: p.item.amount,
        currency: p.item.currency,
        period: p.period,
        interval: p.interval,
        count,
        test: id?.startsWith("rzp_test_"),
      });
    } catch {
      res.status(503).json({ error: "Plan unavailable" });
    }
  });
  router.post("/api/membership/:action", async (req, res) => {
    const user = await auth.current(req.get("authorization"));
    if (!user) {
      res.status(401).json({ error: "Sign in first" });
      return;
    }
    if (!enabled || !plan) {
      res.status(503).json({ error: "Billing is not configured" });
      return;
    }
    const action = req.params.action;
    try {
      const lookup = await pool.query(
        'SELECT * FROM "Membership" WHERE "userId"=$1',
        [user.id],
      );
      const row = lookup.rows[0];
      if (row && !row.subscriptionId) {
        res
          .status(409)
          .json({
            error: "Checkout pending. Contact support if this persists.",
          });
        return;
      }
      let sub = row
        ? await razor("subscriptions/" + encodeURIComponent(row.subscriptionId))
        : null;
      if (sub && (sub.id !== row.subscriptionId || sub.plan_id !== row.planId))
        throw Error();
      if (
        action === "create" &&
        (!sub || ["cancelled", "completed", "expired"].includes(sub.status))
      ) {
        const claim = await pool.query(
          'INSERT INTO "Membership" ("userId","planId") VALUES ($1,$2) ON CONFLICT ("userId") DO UPDATE SET "subscriptionId"=NULL,"planId"=$2,"createdAt"=now() WHERE "Membership"."subscriptionId"=$3 RETURNING "userId"',
          [user.id, plan, row?.subscriptionId ?? null],
        );
        if (!claim.rowCount) throw Error();
        sub = await razor("subscriptions", {
          plan_id: plan,
          total_count: count,
          quantity: 1,
          customer_notify: 1,
          notes: { krikbuzz_user: user.id },
        });
        if (!/^sub_[a-zA-Z0-9]+$/.test(sub.id) || sub.plan_id !== plan)
          throw Error();
        await pool.query(
          'UPDATE "Membership" SET "subscriptionId"=$2 WHERE "userId"=$1',
          [user.id, sub.id],
        );
      }
      if (action === "cancel" && sub?.status === "active")
        sub = await razor("subscriptions/" + sub.id + "/cancel", {
          cancel_at_cycle_end: 1,
        });
      const pro = !!sub && entitled(sub, row?.planId ?? plan);
      if (action === "archive") {
        if (!pro) {
          res.status(403).json({ error: "Active Pro plan required" });
          return;
        }
        const result = await pool.query(
          'SELECT seq,cycle,innings,"over",runs,legal,outcome,commentary FROM "Ball" WHERE "matchId"=$1 ORDER BY seq DESC LIMIT 1000',
          ["demo"],
        );
        res.json(result.rows.reverse());
        return;
      }
      res.json({
        pro,
        status: sub?.status ?? "free",
        until: sub?.current_end,
        checkout:
          sub?.status === "created" &&
          /^https:\/\/(rzp\.io|rzp\.to|[a-z.]*razorpay\.com)\//.test(
            sub.short_url,
          )
            ? sub.short_url
            : null,
      });
    } catch {
      res
        .status(503)
        .json({
          error: "Could not confirm billing. Refresh status before retrying.",
        });
    }
  });
}
