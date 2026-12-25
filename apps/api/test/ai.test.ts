import { it, expect } from "vitest";
import { classify } from "../src/ai/ask.js";
import { choices } from "../src/ai/provider.js";
import {
  facts,
  fallbackIndex,
  lines,
  type Delivery,
} from "../src/ai/phrases.js";
it("rejects invented claims, missing lines and invalid indexes", () => {
  for (const v of [
    { choices: [0], score: 500 },
    { choices: [] },
    { choices: [2] },
    { choices: [-1] },
    { choices: [0.5] },
  ])
    expect(() => choices(v, 1, 1)).toThrow();
});
it("restricts routing to approved intents and unsupported topics", async () => {
  expect(
    (await classify("Score?", async () => ({ intent: "score", sql: "SELECT" })))
      .route,
  ).toBe("rules");
  expect(
    (await classify("Weather?", async () => ({ intent: "score" }))).tool,
  ).toBe("unsupported");
  expect(
    (
      await classify("How is the batting side doing?", async () => ({
        intent: "score",
      }))
    ).tool,
  ).toBe("score");
});
it("excludes extras from batter totals and requires finished innings", () => {
  const b: Delivery = {
    seq: 1,
    play: "Wd",
    score: 1,
    runs: 1,
    over: 1,
    legalBalls: 0,
    wickets: 0,
    wicket: false,
    endOver: false,
    endInnings: false,
    batter: { name: "A" },
    bowler: { name: "B" },
  };
  expect(() => facts([b])).toThrow();
  expect(lines(b)[1]).toContain("0.0 overs");
  const f = facts([
    b,
    {
      ...b,
      seq: 2,
      play: 6,
      runs: 6,
      score: 7,
      legalBalls: 1,
      endInnings: true,
    },
  ]);
  expect(f.options).toContain("A led the batting with 6 runs.");
  expect(f.options).toContain("Over 1 produced 7 runs.");
});

const late: Delivery = {
  seq: 235,
  play: 0,
  batter: { name: "Mira" },
  bowler: { name: "Rao" },
  score: 154,
  wickets: 6,
  legalBalls: 119,
  over: 20,
  runs: 0,
  wicket: false,
  endOver: false,
  endInnings: false,
  target: 158,
};
it("builds pressure from legal balls and keeps the same score in all three readings", () => {
  const options = lines(late);
  expect(options).toHaveLength(3);
  for (const text of options) {
    expect(text).toContain("4 needed off 1 ball!");
    expect(text).toContain("154/6");
  }
  expect(options[fallbackIndex(late)]).toContain("precious dot");
  expect(lines({ ...late, play: "Wd", score: 155, runs: 1 })[1]).toContain(
    "3 needed off 1 ball!",
  );
  expect(
    lines({ ...late, play: 2, score: 156, runs: 2, target: 157 })[1],
  ).toContain("One to win from 1 ball.");
});
it("distinguishes wins, ties and defending the last run", () => {
  const last = { ...late, endInnings: true, legalBalls: 120, endOver: true };
  expect(
    lines({ ...last, play: 4, runs: 4, score: 158, result: "away" })[1],
  ).toContain("That wins it!");
  expect(lines({ ...last, score: 157, result: "tie" })[1]).toContain("a tie");
  expect(lines({ ...last, score: 156, result: "home" })[1]).toContain(
    "win by 1 run.",
  );
  expect(
    lines({
      ...last,
      play: "Nb",
      result: "away",
      legalBalls: 119,
      score: 158,
    })[1],
  ).not.toContain("coming up");
});
it("only calls consecutive events when supplied matching history", () => {
  expect(lines({ ...late, play: 6, previous: 6 })[1]).toContain("Six again!");
  expect(lines({ ...late, play: 6 })[1]).not.toContain("again");
  expect(lines({ ...late, play: "W", previous: "W" })[1]).toContain(
    "Two in two",
  );
  expect(lines({ ...late, play: 4, freeHit: true })[1]).toContain("Free hit.");
});
it("covers every delivery with distinct choices and bounds model selection", () => {
  for (const play of [0, 1, 2, 3, 4, 6, "Wd", "Nb", "B", "Lb", "W"] as const) {
    const ball = { ...late, play, target: null, legalBalls: 12 };
    const options = lines(ball);
    expect(new Set(options).size).toBe(3);
    expect(options[fallbackIndex(ball)]).toContain("154/6");
  }
  expect(choices({ choices: [2] }, 1, 2)).toEqual([2]);
  expect(() => choices({ choices: [3] }, 1, 2)).toThrow();
});
