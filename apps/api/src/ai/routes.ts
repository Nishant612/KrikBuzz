import type { Router } from "express";
import type { Pool } from "pg";
import { z } from "zod";
import { paths } from "@krikbuzz/shared";
import { ask } from "./ask.js";
import type { Generate } from "./provider.js";
export function attachAI(
  router: Router,
  pool: Pool,
  generate: Generate,
  limit: (ip: string) => Promise<number>,
) {
  router.post(paths.ask, async (req, res) => {
    if (req.params.id !== "demo") {
      res.status(404).json({ error: "Match not found" });
      return;
    }
    const input = z
      .strictObject({ question: z.string().trim().min(1).max(300) })
      .safeParse(req.body);
    if (!input.success) {
      res.status(400).json({ error: "Ask a question of 1 to 300 characters" });
      return;
    }
    const retry = await limit(req.ip ?? "unknown").catch(() => -1);
    if (retry < 0) {
      res.status(503).json({ error: "Ask temporarily unavailable" });
      return;
    }
    if (retry) {
      res
        .set("Retry-After", String(retry))
        .status(429)
        .json({ error: "Too many questions" });
      return;
    }
    res.json(await ask(pool, input.data.question, generate));
  });
  router.get("/api/matches/:id/summaries", async (req, res) => {
    if (req.params.id !== "demo") {
      res.status(404).json({ error: "Match not found" });
      return;
    }
    const cycle = req.query.cycle;
    if (
      cycle !== undefined &&
      (typeof cycle !== "string" ||
        !/^\d{1,9}$/.test(cycle) ||
        Number(cycle) < 1)
    ) {
      res.status(400).json({ error: "Invalid cycle" });
      return;
    }
    const { rows } = await pool.query(
      `SELECT cycle,innings,highlights,source FROM "InningsSummary" WHERE "matchId"='demo' AND cycle=coalesce($1::int,(SELECT (state->>'cycle')::int FROM "Match" WHERE id='demo')) ORDER BY innings`,
      [cycle ?? null],
    );
    res.json({ summaries: rows });
  });
}
