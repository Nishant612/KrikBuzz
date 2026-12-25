import { NoQuota } from "../ai/provider.js";
import { stats } from "../operations.js";
import type { Router } from "express";
import type { Pool } from "pg";
import type { Logger } from "pino";
import { chat, paths } from "@krikbuzz/shared";
import type { accounts } from "../auth/service.js";
import { review, type Moderator } from "../ai/moderation.js";
import { save, history } from "./store.js";

export function attachChat(
  router: Router,
  pool: Pool,
  auth: ReturnType<typeof accounts>,
  limit: (id: string) => Promise<number>,
  provider: Moderator,
  log: Logger,
) {
  const exists = async (id: string) =>
    (await pool.query('SELECT 1 FROM "Match" WHERE id=$1', [id])).rowCount ===
    1;
  router.get(paths.chat, async (req, res) => {
    const id = String(req.params.id);
    const before = req.query.before ?? null;
    if (
      before !== null &&
      (typeof before !== "string" ||
        !/^\d{1,19}$/.test(before) ||
        BigInt(before) < 1n ||
        BigInt(before) > 9223372036854775807n)
    ) {
      res.status(400).json({ error: "Invalid history cursor" });
      return;
    }
    if (!(await exists(id))) {
      res.status(404).json({ error: "Match not found" });
      return;
    }
    res.json(await history(pool, id, before));
  });
  router.post(paths.chat, async (req, res) => {
    const user = await auth.current(req.get("authorization"));
    if (!user) {
      res
        .set("WWW-Authenticate", "Bearer")
        .status(401)
        .json({ error: "Authentication required" });
      return;
    }
    const input = chat.safeParse(req.body);
    if (!input.success) {
      res.status(400).json({ error: "Send 1–500 characters of plain text." });
      return;
    }
    const match = String(req.params.id);
    if (!(await exists(match))) {
      res.status(404).json({ error: "Match not found" });
      return;
    }
    const retry = await limit(user.id).catch(() => -1);
    if (retry > 0) {
      res
        .set("Retry-After", String(Math.ceil(retry / 1000)))
        .status(429)
        .json({
          error: "Five chat attempts per ten seconds. Try again shortly.",
          retryAfterMs: retry,
        });
      return;
    }
    const requestId = res.getHeader("X-Request-ID");
    if (retry !== 0) {
      log.warn({ requestId }, "Chat limiter unavailable");
      res.status(503).json({ error: "Chat temporarily unavailable" });
      return;
    }
    const start = performance.now();
    let verdict;
    try {
      verdict = await review(input.data.text, provider);
    } catch (error) {
      stats.moderationUnavailable++;
      if (error instanceof NoQuota) {
        res
          .set("Retry-After", "60")
          .status(503)
          .json({
            error:
              "Free moderation budget unavailable. Try again later. Your message was not posted.",
          });
        return;
      }
      log.warn({ requestId }, "Chat moderation unavailable");
      res
        .set("Retry-After", "5")
        .status(503)
        .json({ error: "Moderation temporarily unavailable. Please retry." });
      return;
    }
    log.info(
      { requestId, verdict, durationMs: Math.round(performance.now() - start) },
      "Chat moderation",
    );
    if (verdict === "safe") stats.moderationAccepted++;
    else stats.moderationBlocked++;
    if (verdict !== "safe") {
      res.status(422).json({
        error: "Message blocked. Keep chat respectful and about cricket.",
      });
      return;
    }
    const message = await save(pool, match, user, input.data.text);
    res.status(201).json({ message });
  });
}
