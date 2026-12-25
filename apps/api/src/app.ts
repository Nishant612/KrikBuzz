import helmet from "helmet";
import cors from "cors";
import express from "express";
import { randomUUID } from "node:crypto";
import type { Logger } from "pino";
import { health, paths } from "@krikbuzz/shared";

export function createApp(
  log: Logger,
  ready: () => Promise<boolean>,
  auth?: express.Router,
  origin?: string,
): express.Express {
  const app = express();
  const authUrl = process.env.SUPABASE_URL;
  const connectSrc = [
    "'self'",
    ...(origin ? [origin.replace(/^http/, "ws")] : []),
    ...(authUrl ? [new URL(authUrl).origin] : []),
  ];
  app.use(
    helmet({ contentSecurityPolicy: { directives: { connectSrc } } }),
    cors({ origin: origin ?? false, credentials: true }),
  );
  app.disable("x-powered-by");
  app.use((req, res, next) => {
    const requestId = randomUUID();
    const start = performance.now();
    res.set("X-Request-ID", requestId).set("Cache-Control", "no-store");
    res.on("finish", () =>
      log.info(
        {
          requestId,
          method: req.method,
          route: req.route?.path ?? "unknown",
          status: res.statusCode,
          durationMs: Math.round(performance.now() - start),
        },
        "Request completed",
      ),
    );
    next();
  });
  app.get(paths.health, (_req, res) => {
    res.json(health.parse({ status: "ok" }));
  });
  app.get("/api/ready", async (_req, res) => {
    const ok = await ready();
    res.status(ok ? 200 : 503).json({ status: ok ? "ready" : "unavailable" });
  });
  if (auth) app.use(express.json({ limit: "16kb" }), auth);
  if (process.env.KB_HOSTED === "true") {
    const site = "apps/web/dist";
    app.use(express.static(site, { index: "index.html", dotfiles: "deny" }));
    app.get(
      ["/chat", "/ask", "/predict", "/insights", "/scorecard"],
      (_req, res) => res.sendFile("index.html", { root: site }),
    );
  }
  app.use((_req, res) => {
    res.status(404).json({ error: "Not found" });
  });
  const handleError: express.ErrorRequestHandler = (_err, _req, res, next) => {
    if (res.headersSent) return next(_err);
    if ([400, 413, 415].includes(_err?.status)) {
      res.status(_err.status).json({ error: "Invalid request body" });
      return;
    }
    log.error({ requestId: res.getHeader("X-Request-ID") }, "Request failed");
    res.status(500).json({ error: "Internal server error" });
  };
  app.use(handleError);
  return app;
}
