import { cachedModerator } from "./ai/moderated-cache.js";
import { heartbeat, operations } from "./operations.js";
import { attachPush } from "./push.js";
import { groq } from "./ai/groq.js";
import { provider } from "./ai/provider.js";
import { attachAI } from "./ai/routes.js";
import { attachChat } from "./chat/routes.js";
import { attachPredictions } from "./predictions/routes.js";
import { gateway } from "./websocket/hub.js";
import { simulator } from "./cricket/runtime.js";
import { database } from "./db.js";
import { accounts } from "./auth/service.js";
import { routes } from "./auth/routes.js";
import { pino } from "pino";
import { parseConfig } from "./config.js";
import { createApp } from "./app.js";
import { infrastructure } from "./infra.js";

const config = parseConfig(process.env);
const log = pino({
  level: config.LOG_LEVEL,
  redact: [
    "password",
    "token",
    "authorization",
    "*.password",
    "*.token",
    "*.authorization",
    "DATABASE_URL",
    "REDIS_URL",
    "JWT_SECRET",
    "VAPID_PRIVATE_KEY",
    "*.VAPID_PRIVATE_KEY",
    "endpoint",
    "*.endpoint",
    "GROQ_API_KEY",
    "*.GROQ_API_KEY",
    "GEMINI_API_KEY",
    "*.GEMINI_API_KEY",
  ],
});
const infra = infrastructure(config);
const db = database(config.DATABASE_URL);
const ai = provider(config);
const warm = () =>
  void ai
    .generate("commentary", [], [])
    .catch(() => log.warn("Using local commentary"));
const warmTimer = setInterval(warm, 60000).unref();
if (config.SIMULATOR_ENABLED && config.GROQ_FREE_ENABLED) warm();
else clearInterval(warmTimer);
const cricket = simulator(config, log, ai.tone);
const auth = accounts(db, config);
attachPush(cricket.router, cricket.pool, auth, config);
attachPredictions(cricket.router, cricket.pool, auth);

attachAI(cricket.router, cricket.pool, ai.generate, (ip) =>
  infra.limit("ask:" + ip),
);
const moderate = groq(config);
if (!config.GROQ_FREE_ENABLED || !config.GROQ_API_KEY)
  log.warn("Groq disabled. Chat posts will fail closed.");
attachChat(
  cricket.router,
  cricket.pool,
  auth,
  infra.chatLimit,
  cachedModerator(async (text) => {
    await ai.permit("chat");
    return moderate(text);
  }),
  log,
);
operations(
  cricket.router,
  cricket.pool,
  auth,
  (): ReturnType<typeof gateway> => sockets,
);
const app = createApp(
  log,
  async (): Promise<boolean> =>
    !stopping && sockets.ready && (await infra.ready()),
  routes(auth, infra.limit).use(cricket.router),
  config.CORS_ORIGIN,
);
if (process.env.TRUST_EDGE === "true") app.set("trust proxy", 1);
const server = app.listen(config.PORT, () =>
  log.info({ port: config.PORT }, "API listening"),
);
const sockets = gateway(server, config, log);
const stopMetrics = heartbeat(cricket.pool, "gateway", log, () => ({
  active: sockets.active,
  redisReady: sockets.ready,
  signals: sockets.relay.signals,
}));
cricket.start(sockets.publish);
let stopping = false;
function stop() {
  if (stopping) return;
  stopping = true;
  stopMetrics();
  const timer = setTimeout(() => process.exit(1), 10000).unref();
  clearInterval(warmTimer);
  ai.close();
  const drain = sockets.close();
  server.close(async () => {
    await Promise.all([
      drain,
      cricket.close(),
      infra.close(),
      db.$disconnect(),
    ]);
    clearTimeout(timer);
    log.info("API stopped");
    if (process.connected) process.disconnect();
  });
}
process.once("SIGINT", stop);
process.once("SIGTERM", stop);

if (process.send)
  process.on("message", (message) => {
    if (message === "drain") stop();
  });
