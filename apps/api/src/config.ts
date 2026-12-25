import { z } from "zod";

import { createECDH } from "node:crypto";
function registerPair(priv: string, pub: string) {
  const pair = createECDH("prime256v1");
  pair.setPrivateKey(Buffer.from(priv, "base64url"));
  return pair.getPublicKey("base64url") === pub && /^[\w-]{43}$/.test(priv);
}
const budget = z.coerce.number().int().min(1).max(1000000);
const schema = z.object({
  AI_FAILOVER: z
    .enum(["true", "false"])
    .default("false")
    .transform((v) => v === "true"),
  AI_GROQ_RPM: budget.default(6),
  AI_GEMINI_RPM: budget.default(5),
  AI_GROQ_DAY: budget.default(85),
  AI_GEMINI_DAY: budget.default(50),
  AI_COMMENTARY_DAY: budget.default(40),
  AI_ASK_DAY: budget.default(15),
  AI_CHAT_DAY: budget.default(80),
  AI_SUMMARY_DAY: budget.default(10),
  VAPID_PRIVATE_KEY: z.string().default(""),
  VAPID_PUBLIC_KEY: z.string().default(""),
  VAPID_SUBJECT: z.string().default(""),
  GROQ_FREE_ENABLED: z
    .enum(["true", "false"])
    .default("false")
    .transform((v) => v === "true"),
  AI_PROVIDER: z.enum(["groq", "gemini"]).default("groq"),
  GROQ_API_KEY: z.string().trim().default(""),
  GROQ_MODEL: z.string().trim().default(""),
  GEMINI_API_KEY: z.string().trim().default(""),
  GEMINI_MODEL: z
    .string()
    .trim()
    .regex(/^(gemini-[a-z0-9.-]+)?$/)
    .default(""),
  SIMULATOR_ENABLED: z
    .enum(["true", "false"])
    .default("true")
    .transform((v) => v === "true"),
  SIMULATOR_INTERVAL_MS: z.coerce
    .number()
    .int()
    .min(100)
    .max(3000)
    .default(3000),
  SIMULATOR_MATCH_ID: z.literal("demo").default("demo"),
  SIMULATOR_SEED: z.coerce
    .number()
    .int()
    .min(0)
    .max(4294967295)
    .default(20261223),
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),
  LOG_LEVEL: z
    .enum(["trace", "debug", "info", "warn", "error", "fatal", "silent"])
    .default("info"),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
  DIRECT_URL: z.url({ protocol: /^postgres(ql)?$/ }),
  REDIS_URL: z.url({ protocol: /^rediss?$/ }),
  JWT_SECRET: z.string().min(32),
  JWT_EXPIRES_IN: z.string().regex(/^[1-9]\d*[smhd]$/),
  CORS_ORIGIN: z.url({ protocol: /^https?$/ }),
});
export function parseConfig(input: NodeJS.ProcessEnv) {
  const result = schema.safeParse(input);
  if (!result.success) {
    throw new Error(
      "Invalid configuration fields " +
        result.error.issues.map((i) => i.path.join(".")).join(", "),
    );
  }
  const {
    VAPID_PUBLIC_KEY: pub,
    VAPID_PRIVATE_KEY: priv,
    VAPID_SUBJECT: subject,
  } = result.data;
  if (pub || priv || subject) {
    try {
      const url = new URL(subject);
      if (
        !(
          url.protocol === "https:" ||
          (url.protocol === "mailto:" &&
            z.email().safeParse(url.pathname).success)
        ) ||
        url.username ||
        url.password ||
        !registerPair(priv, pub)
      )
        throw Error();
    } catch {
      throw Error(
        "Invalid VAPID configuration. Supply a matching key pair and contact or leave all three blank.",
      );
    }
  }
  return result.data;
}
export type Config = z.infer<typeof schema>;
