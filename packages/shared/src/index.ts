import { z } from "zod";

export const health = z.strictObject({ status: z.literal("ok") });
export type Health = z.infer<typeof health>;
export const paths = {
  health: "/api/health",
  signup: "/api/auth/signup",
  login: "/api/auth/login",
  matches: "/api/matches",
  balls: "/api/matches/:id/balls",
  socket: "/ws",
  predictions: "/api/matches/:id/predictions",
  leaderboard: "/api/matches/:id/leaderboard",
  chat: "/api/matches/:id/chat",
  ask: "/api/matches/:id/ask",
  simulate: "/api/matches/:id/simulate",
} as const;
export const ball = z.looseObject({
  type: z.literal("ball"),
  seq: z.int().positive(),
});
export const prediction = z.strictObject({
  cycle: z.int().positive().optional(),
  innings: z.int().min(1).max(2),
  over: z.int().min(1).max(20),
  bucket: z.enum(["0-5", "6-10", "11+"]),
});
export const chat = z.strictObject({
  text: z
    .string()
    .trim()
    .min(1)
    .max(500)
    .refine(
      (t) =>
        /[^\s\p{Cf}]/u.test(t) &&
        !/[\p{Cc}<>\u202A-\u202E\u2066-\u2069]/u.test(t),
    ),
});
export const ask = z.object({ question: z.string().trim().min(1) });
export const answer = z.object({ answer: z.string().min(1) });
export const login = z.strictObject({
  email: z.string().trim().toLowerCase().max(254).pipe(z.email()),
  password: z.string().min(8).max(128),
});
export const signup = login.extend({ name: z.string().trim().min(1).max(80) });
export { connectFeed, sequenceAction } from "./feed.js";
// Only explicitly public fields may leave the gateway.
const publicBase = z.object({
  matchId: z.string(),
  eventId: z.string().min(1),
});
export const sideEvent = z.discriminatedUnion("type", [
  publicBase.extend({
    type: z.literal("commentary"),
    ballSeq: z.int().positive(),
    text: z.string(),
    source: z.enum(["ai", "fallback"]),
  }),
  publicBase.extend({
    type: z.literal("chat"),
    id: z.string().optional(),
    createdAt: z.string().optional(),
    name: z.string(),
    text: z.string(),
  }),
  publicBase.extend({
    type: z.enum(["prediction_open", "prediction_locked"]),
    voided: z.boolean().optional(),
    cycle: z.int().positive(),
    innings: z.int().positive(),
    over: z.int().positive(),
  }),
  publicBase.extend({
    type: z.literal("leaderboard_update"),
    innings: z.int().optional(),
    over: z.int().optional(),
    runs: z.int().optional(),
    bucket: prediction.shape.bucket.optional(),
    top: z
      .array(
        z.object({
          userId: z.uuid(),
          name: z.string(),
          totalPoints: z.int(),
          correctPredictions: z.int(),
          attempts: z.int(),
          accuracy: z.number(),
          rank: z.int(),
        }),
      )
      .max(10)
      .optional(),
    cycle: z.int().positive(),
  }),
  publicBase.extend({
    type: z.literal("innings_summary"),
    source: z.enum(["ai", "fallback"]).optional(),
    cycle: z.int().positive(),
    innings: z.int().positive(),
    highlights: z.array(z.string()).length(3),
  }),
  publicBase.extend({ type: z.literal("error"), code: z.string() }),
]);
