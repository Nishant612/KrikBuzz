import { Queue, Worker } from "bullmq";
import { createHash } from "node:crypto";
import type { Logger } from "pino";
import type { Pool } from "pg";
import { discover, processWork, type Work } from "./jobs.js";
import type { Generate } from "./provider.js";

export function startQueue(
  pool: Pool,
  config: { DATABASE_URL: string; REDIS_URL: string },
  generate: Generate,
  log: Logger,
) {
  const url = new URL(config.REDIS_URL);
  const connection = {
    host: url.hostname,
    port: Number(url.port || 6379),
    db: Number(url.pathname.slice(1) || 0),
    maxRetriesPerRequest: null,
    ...(url.username ? { username: decodeURIComponent(url.username) } : {}),
    ...(url.password ? { password: decodeURIComponent(url.password) } : {}),
    ...(url.protocol === "rediss:" ? { tls: {} } : {}),
  };
  const name =
    "kb-ai-" +
    createHash("sha256")
      .update(new URL(config.DATABASE_URL).pathname)
      .digest("hex")
      .slice(0, 16);
  const queue = new Queue<Work>(name, { connection });
  const worker = new Worker<Work>(
    name,
    async (job) => {
      const start = Date.now();
      const source = await processWork(
        pool,
        job.data,
        generate,
        job.attemptsMade >= 2,
      );
      log.info(
        { kind: job.name, source, durationMs: Date.now() - start },
        "AI job finished",
      );
    },
    { connection, concurrency: 2 },
  );
  let stopped = false,
    timer: NodeJS.Timeout | undefined;
  const warn = () => log.warn("Background queue unavailable");
  queue.on("error", warn);
  worker.on("error", warn);
  worker.on("failed", (job) =>
    log.warn({ kind: job?.name, attempt: job?.attemptsMade }, "AI job failed"),
  );
  // One outstanding batch per lane. SQL retains pending work even after Redis loss.
  async function schedule() {
    try {
      for (const kind of ["summary", "commentary"] as const) {
        if (stopped) return;
        const work = await discover(pool, kind);
        if (!work) continue;
        const jobId =
          work.kind === "summary"
            ? "innings-" + work.cycle + "-" + work.innings
            : "balls-" + work.seqs[0];
        const existing = await queue.getJob(jobId);
        if (existing) {
          if (
            (await existing.isFailed()) &&
            Date.now() - (existing.finishedOn ?? 0) > 60000
          )
            await existing.remove();
          continue;
        }
        await queue.add(kind, work, {
          jobId,
          attempts: 3,
          backoff: { type: "exponential", delay: 1000 },
          removeOnComplete: true,
          removeOnFail: 50,
        });
      }
    } catch {
      warn();
    } finally {
      if (!stopped) timer = setTimeout(schedule, 800);
    }
  }
  void schedule();
  return {
    queue,
    worker,
    async close() {
      stopped = true;
      clearTimeout(timer);
      await worker.close();
      await queue.close();
    },
  };
}
