import { it, expect } from "vitest";
import { compose, scenes } from "../src/ai/script.js";
import { classify } from "../src/ai/ask.js";
import type { Delivery } from "../src/ai/phrases.js";

const ball: Delivery = {
  seq: 42,
  play: 4,
  score: 62,
  wickets: 2,
  legalBalls: 37,
  runs: 4,
  wicket: false,
  endOver: false,
  endInnings: false,
  over: 7,
  batter: { name: "A Kumar" },
  bowler: { name: "S Patel" },
};
it("accepts composed clauses and rejects invented scores, participants and events", () => {
  const text = "Big hit! Four! A Kumar finds the rope! 62/2 after 6.1 overs.";
  expect(compose([ball], [text])).toEqual([text]);
  for (const bad of ["99/2", "A Smith", "A catch!", "a record!"])
    expect(() => compose([ball], [text.replace("62/2", bad)])).toThrow();
  expect(() => compose([ball, ball], [text])).toThrow();
});
it("requires the right commentary for each ball in a batch", () => {
  const balls: Delivery[] = [
    ball,
    { ...ball, play: "Wd", seq: 43, score: 63, runs: 1 },
  ];
  const lines = scenes(balls).map((s) =>
    [s.calls[0], s.context, s.endings[0]].filter(Boolean).join(" "),
  );
  expect(compose(balls, lines)).toEqual(lines);
  expect(() => compose(balls, lines.reverse())).toThrow();
});
it("reports the actual provider and never accepts its numbers", async () => {
  const q = "Who is the top scorer?";
  expect(
    (await classify(q, async () => ({ intent: "scorer", vendor: "gemini" })))
      .route,
  ).toBe("gemini");
  expect(
    (
      await classify(q, async () => ({
        intent: "scorer",
        vendor: "gemini",
        score: 987,
      }))
    ).route,
  ).toBe("rules");
});
