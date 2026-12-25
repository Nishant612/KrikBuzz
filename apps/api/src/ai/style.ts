import { z } from "zod";
import type { Delivery } from "./phrases.js";
const scenes = [
  "routine dot",
  "consecutive dots",
  "single",
  "two or three",
  "four",
  "six",
  "successive boundaries",
  "bowled",
  "ninth wicket",
  "back-to-back wickets",
  "wide or no-ball",
  "bye or leg bye",
  "free hit",
  "dot in the final twelve balls of a chase",
  "late chase runs",
  "end of first innings",
  "match won chasing",
  "target defended",
  "match tied",
] as const;
export function scene(b: Delivery) {
  if (b.result) return b.result === "away" ? 16 : b.result === "home" ? 17 : 18;
  if (b.endInnings) return 15;
  if (b.play === "W") return b.previous === "W" ? 9 : b.wickets === 9 ? 8 : 7;
  if (b.freeHit) return 12;
  if (b.play === 4 || b.play === 6)
    return b.previous === 4 || b.previous === 6 ? 6 : b.play === 4 ? 4 : 5;
  if (b.play === "Wd" || b.play === "Nb") return 10;
  if (b.target != null && b.legalBalls >= 108) return b.play === 0 ? 13 : 14;
  if (b.play === "B" || b.play === "Lb") return 11;
  return b.play === 0 ? (b.previous === 0 ? 1 : 0) : b.play === 1 ? 2 : 3;
}
export const styleScenes = Object.fromEntries(
  scenes.map((s, i) => ["s" + i, s]),
);
export const pairs = ["01", "02", "10", "12", "20", "21"] as const;
export const pairProperties = Object.fromEntries(
  Object.keys(styleScenes).map((k) => [k, { type: "string", enum: pairs }]),
);
export function unpack(raw: unknown) {
  const values = z.record(z.string(), z.enum(pairs)).parse(raw);
  const keys = Object.keys(styleScenes);
  if (
    Object.keys(values).length !== keys.length ||
    keys.some((k) => !values[k])
  )
    throw Error("Incomplete style guide");
  return { choices: keys.flatMap((k) => values[k]!.split("").map(Number)) };
}
export const styleRequest = scenes.flatMap((s) => [
  s + " primary",
  s + " alternate",
]);
export const styleSchema = z.strictObject({
  choices: z.array(z.int().min(0).max(2)).length(styleRequest.length),
});
export function selectStyles(plan: unknown, balls: Delivery[]) {
  const { choices } = styleSchema.parse(plan);
  return { choices: balls.map((b) => choices[scene(b) * 2 + (b.seq % 2)]!) };
}
