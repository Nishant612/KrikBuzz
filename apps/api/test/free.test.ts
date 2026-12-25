import { it, expect, vi } from "vitest";
import { cachedModerator } from "../src/ai/moderated-cache.js";
import { selectStyles, styleRequest } from "../src/ai/style.js";
import type { Delivery } from "../src/ai/phrases.js";
import { review } from "../src/ai/moderation.js";
it("shares exact safe verdicts without skipping the local veto, and expires them", async () => {
  let now = 0;
  const check = vi.fn(async () => ({
    allowed: true,
    category: "safe",
    reason: "sport",
  }));
  const cached = cachedModerator(check, () => now);
  await Promise.all([cached("Four!"), cached("Four!")]);
  for (let i = 0; i < 25; i++)
    expect(await review("Four!", cached)).toBe("safe");
  expect(check).toHaveBeenCalledTimes(1);
  expect(await review("Four! idiot", cached)).toBe("abuse");
  now += 21600001;
  await cached("Four!");
  expect(check).toHaveBeenCalledTimes(3);
});
it("does not cache a provider failure", async () => {
  const check = vi.fn(async () => {
    throw Error("offline");
  });
  const cached = cachedModerator(check);
  for (let i = 0; i < 2; i++) await expect(cached("Six")).rejects.toThrow();
  expect(check).toHaveBeenCalledTimes(2);
});
it("requires two validated model choices for every scene and keeps delivery order", () => {
  const plan = { choices: styleRequest.map((_, i) => i % 2) };
  const balls = [
    { seq: 5, play: 4 },
    { seq: 6, play: 0 },
  ] as Delivery[];
  expect(selectStyles(plan, balls).choices).toEqual([1, 0]);
  expect(() => selectStyles({ choices: [1] }, balls)).toThrow();
  expect(() => selectStyles({ ...plan, score: 99 }, balls)).toThrow();
});
