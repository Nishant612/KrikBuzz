import type { Pool } from "pg";
import type { Router } from "express";
import { paths, prediction } from "@krikbuzz/shared";
import type { accounts } from "../auth/service.js";
import { submit, readBoard } from "./service.js";
export function attachPredictions(
  router: Router,
  pool: Pool,
  auth: ReturnType<typeof accounts>,
) {
  router.post(paths.predictions, async (req, res) => {
    const user = await auth.current(req.get("authorization"));
    if (!user) {
      res
        .set("WWW-Authenticate", "Bearer")
        .status(401)
        .json({ error: "Authentication required" });
      return;
    }
    const parsed = prediction.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid prediction" });
      return;
    }
    const result = await submit(
      pool,
      String(req.params.id),
      user.id,
      parsed.data,
    );
    res.status(result.status).json(result.body);
  });
  router.get(paths.leaderboard, async (req, res) => {
    const header = req.get("authorization");
    const user = header === undefined ? null : await auth.current(header);
    if (header !== undefined && !user) {
      res
        .set("WWW-Authenticate", "Bearer")
        .status(401)
        .json({ error: "Authentication required" });
      return;
    }
    const result = await readBoard(pool, String(req.params.id), user?.id);
    if (!result) {
      res.status(404).json({ error: "Match not found" });
      return;
    }
    res.json(result);
  });
}
