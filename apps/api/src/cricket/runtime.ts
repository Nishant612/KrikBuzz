import { atomicWriter, type Committed } from "./atomic.js";
import { stats } from "../operations.js";
import { windowSql } from "../predictions/service.js";
import pg from "pg";
import express from "express";
import type { Logger } from "pino";
import type { Config } from "../config.js";
import { initial, scorecard } from "./engine.js";
import { roster, tick } from "./store.js";
import { paths } from "@krikbuzz/shared";

export function simulator(
  config: Config,
  log: Logger,
  tone?: import("../ai/live.js").Tone,
): {
  pool: pg.Pool;
  router: express.Router;
  start(onCommit?: (event: Committed) => void): void;
  close(): Promise<void>;
} {
  const pool = new pg.Pool({
    connectionString: config.DATABASE_URL,
    connectionTimeoutMillis: 8000,
    max: 6,
  });
  pool.on("error", () => log.error("Cricket database disconnected"));
  const router = express.Router();
  let timer: NodeJS.Timeout | undefined,
    closed = false;
  // The two fixed XIs are immutable for the lifetime of this process.
  let cached: Awaited<ReturnType<typeof roster>> | undefined;
  async function getTeams() {
    return (cached ??= await roster(pool));
  }
  // Keep election and writes on one direct session. A lost lock therefore
  // cannot leave a stale simulator issuing writes on another connection.
  const pooled = new URL(config.DATABASE_URL).port === "6543";
  // Keep one warm writer connection separate from concurrent HTTP reads.
  const election = new pg.Pool(
    pooled
      ? {
          connectionString: config.DATABASE_URL,
          max: 1,
          keepAlive: true,
          idleTimeoutMillis: 0,
          connectionTimeoutMillis: 5000,
          query_timeout: 5000,
        }
      : {
          connectionString: config.DIRECT_URL,
          max: 1,
          connectionTimeoutMillis: 8000,
          application_name: "krikbuzz-simulator-" + process.pid,
          statement_timeout: 5000,
          query_timeout: 6500,
          options:
            "-c idle_session_timeout=15000 -c idle_in_transaction_session_timeout=10000",
        },
  );
  let session: pg.PoolClient | undefined,
    leader = false,
    running: Promise<void> | undefined;
  function release() {
    const old = session;
    session = undefined;
    leader = false;
    old?.release(true);
  }
  // Transaction poolers cannot retain a session lock. tick() locks and
  // rechecks the match row and due time inside the scoring transaction.
  election.on("error", () => log.warn("Writer connection interrupted"));
  const fast = pooled || process.env.KB_ATOMIC_DELIVERY === "true";
  const write = atomicWriter(tone);
  let committed: ((event: Committed) => void) | undefined;
  async function run() {
    let wait = pooled ? 200 : 150;
    try {
      if (!pooled && !session) {
        const acquired = await election.connect();
        session = acquired;
        acquired.on("error", () => {
          if (session === acquired) release();
        });
      }
      const c = session ?? election;
      if (!pooled && !leader) {
        const { rows } = await c.query(
          "SELECT pg_try_advisory_lock(126263,1) AS elected,pg_backend_pid() AS backend",
        );
        if (!rows[0].elected || closed || session !== c) return;
        leader = true;
        log.info({ backend: rows[0].backend }, "Simulator elected");
      }
      if (fast) {
        const teams = await getTeams();
        if (closed) return;
        const start = performance.now();
        const interval = Math.min(pooled ? 2600 : 2400, config.SIMULATOR_INTERVAL_MS);
        const event = await write(c, teams, interval, config.SIMULATOR_SEED);
        if (event) {
          stats.deliveries++;
          stats.tickMs = Math.round(performance.now() - start);
          wait = Math.max(
            10,
            Math.min(pooled ? 2820 : 2650, config.SIMULATOR_INTERVAL_MS) - stats.tickMs,
          );
          committed?.(event);
          log.info(
            { seq: event.ball.seq, cycle: event.ball.cycle },
            "Committed delivery",
          );
        }
        return;
      }
      const pending = await c.query(
        `SELECT 1 FROM "Match" WHERE id='demo' AND ("nextTick" IS NULL OR "nextTick"<=now() OR EXISTS (SELECT 1 FROM "SimulationRequest" WHERE "matchId"='demo' AND "processedAt" IS NULL))`,
      );
      if (pending.rowCount && !closed) {
        const started = performance.now();
        const ball = await tick(
          c,
          await getTeams(),
          Math.min(2550, config.SIMULATOR_INTERVAL_MS),
          config.SIMULATOR_SEED,
          tone,
        );
        stats.tickMs = Math.round(performance.now() - started);
        if (ball) stats.deliveries++;
        if (ball)
          log.info({ seq: ball.seq, cycle: ball.cycle }, "Committed delivery");
      }
    } catch (error) {
      release();
      log.error(
        { code: (error as { code?: string }).code },
        "Simulator session failed. Retrying",
      );
    } finally {
      if (!closed)
        timer = setTimeout(startRun, fast ? wait : leader ? 150 : 250);
    }
  }
  function startRun() {
    running = run();
  }

  router.get(paths.matches, async (_req, res) => {
    const teams = await getTeams();
    const {
      rows: [match],
    } = await pool.query(
      `SELECT state,"lastSeq",(SELECT outcome || jsonb_build_object('commentary',commentary,'commentarySource',"commentarySource") FROM "Ball" WHERE "matchId"=$1 AND seq="Match"."lastSeq") AS latest,(SELECT min(seq) FROM "Ball" WHERE "matchId"=$1 AND cycle=coalesce(("Match".state->>'cycle')::int,1)) AS first_seq,(SELECT row_to_json(w) FROM (${windowSql}) w) AS window FROM "Match" WHERE id=$1`,
      ["demo"],
    );
    res.json({
      matches: [
        {
          id: "demo",
          lastSeq: Number(match.lastSeq),
          latest: match.latest,
          firstSeq: Number(match.first_seq ?? 1),
          predictionWindow: match.window,
          teams,
          ...scorecard(match.state ?? initial(), teams),
        },
      ],
    });
  });
  router.get(paths.balls, async (req, res) => {
    if (req.params.id !== "demo") {
      res.status(404).json({ error: "Match not found" });
      return;
    }
    const since = req.query.since ?? "0";
    if (
      typeof since !== "string" ||
      !/^\d+$/.test(since) ||
      !Number.isSafeInteger(Number(since))
    ) {
      res.status(400).json({ error: "Invalid cursor" });
      return;
    }
    const { rows } = await pool.query(
      `SELECT outcome,commentary,"commentarySource" FROM "Ball" WHERE "matchId"='demo' AND seq>$1 ORDER BY seq`,
      [Number(since)],
    );
    res.json({
      balls: rows.map((r) => ({
        ...r.outcome,
        commentary: r.commentary,
        commentarySource: r.commentarySource,
      })),
    });
  });
  return {
    pool,
    router,
    start(onCommit) {
      committed = onCommit;
      if (config.SIMULATOR_ENABLED && !running && !closed) startRun();
    },
    async close() {
      closed = true;
      clearTimeout(timer);
      await running;
      release();
      await election.end();
      await pool.end();
    },
  };
}
