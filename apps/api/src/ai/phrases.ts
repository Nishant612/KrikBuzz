import type { Play } from "../cricket/engine.js";
import { overs } from "../cricket/engine.js";
export type Delivery = {
  seq: number;
  target?: number | null;
  previous?: Play | null;
  freeHit?: boolean;
  result?: "home" | "away" | "tie" | null;
  play: Play;
  batter: { name: string };
  bowler: { name: string };
  score: number;
  wickets: number;
  legalBalls: number;
  over: number;
  runs: number;
  wicket: boolean;
  endOver: boolean;
  endInnings: boolean;
};
// Derive the situation from this delivery, never from the current match head.
export function situation(ball: Delivery) {
  const {
    score,
    legalBalls,
    wickets,
    play,
    target,
    result,
    endInnings,
    endOver,
  } = ball;
  const left = 120 - legalBalls;
  if (result === "away") return "That wins it! The chase is over.";
  if (result === "tie") return "All square! The match ends in a tie.";
  if (result === "home")
    return target != null
      ? "They’ve defended it! A win by " +
          (target - 1 - score) +
          (target - 1 - score === 1 ? " run." : " runs.")
      : "The defence holds!";
  if (endInnings)
    return (
      (wickets === 10 ? "All out. " : "Innings over. ") +
      (score + 1) +
      " to win."
    );
  if (target != null && left <= 12) {
    const need = target - score;
    if (need === 1)
      return (
        "Scores level! One to win from " +
        left +
        (left === 1 ? " ball." : " balls.")
      );
    return need + " needed off " + left + (left === 1 ? " ball!" : " balls.");
  }
  if (play === "Nb") return "Free hit coming up.";
  if (wickets === 9 && play === "W") return "One wicket left.";
  if (endOver && legalBalls === 36) return "That closes the powerplay.";
  if (endOver) return "Over complete.";
  return "";
}
export function callsFor(ball: Delivery) {
  const {
    play: p,
    batter: { name: b },
    bowler: { name: a },
    previous: prev,
  } = ball;
  const late = ball.target != null && ball.legalBalls >= 108;
  // Measured, expressive and analytical, all with the same score and situation.
  const calls: Record<Play, [string, string, string]> = {
    0: [
      a + " keeps " + b + " quiet.",
      late
        ? "A precious dot for " + a + "!"
        : prev === 0
          ? "Another dot! " + a + " is turning the screw."
          : "Nothing doing! A dot for " + a + ".",
      b + " can’t get a run off " + a + ".",
    ],
    1: [
      b + " takes a single.",
      ball.result === "away"
        ? b + " gets the single!"
        : "Just the one for " + b + ".",
      a + " concedes a single to " + b + ".",
    ],
    2: [
      b + " picks up two.",
      "Back for the second! Two for " + b + ".",
      a + " gives up a couple to " + b + ".",
    ],
    3: [
      b + " runs three.",
      "They’ve come back for a third! " + b + " takes three.",
      b + " gets three off " + a + ".",
    ],
    4: [
      "Four for " + b + ".",
      prev === 4 || prev === 6
        ? "Back-to-back boundaries! Four more for " + b + "!"
        : "Four! " + b + " finds the rope!",
      b + " finds the boundary off " + a + " for four.",
    ],
    6: [
      "Six for " + b + " off " + a + ".",
      prev === 6
        ? "Six again! " + b + " goes big twice in a row!"
        : "All the way! Six for " + b + "!",
      b + " clears the rope for six.",
    ],
    W: [
      a + " bowls " + b + ".",
      prev === "W"
        ? "Two in two for the fielding side! " + a + " bowls " + b + "!"
        : "Bowled! " + a + " has knocked over " + b + "!",
      "The stumps are hit. " + b + " is bowled by " + a + ".",
    ],
    Wd: [
      "Wide from " + a + ".",
      "Oh, a wide from " + a + "!",
      a + " concedes a wide. One extra.",
    ],
    Nb: [
      "No-ball from " + a + ".",
      "Oh no! A no-ball from " + a + "!",
      a + " concedes a no-ball. One extra.",
    ],
    B: ["One bye.", "They sneak a bye!", "One bye added to the extras."],
    Lb: [
      "A leg bye.",
      "They’re through for a leg bye!",
      "One leg bye added to the total.",
    ],
  };
  return calls[p].map((text) => (ball.freeHit ? "Free hit. " : "") + text);
}
export function lines(ball: Delivery) {
  const score = ball.score + "/" + ball.wickets;
  const context = situation(ball);
  return callsFor(ball).map((text, i) =>
    [
      text,
      context,
      score + (i === 1 ? " after " + overs(ball.legalBalls) + " overs." : "."),
    ]
      .filter(Boolean)
      .join(" "),
  );
}
export function fallbackIndex(ball: Delivery) {
  if (
    ball.endInnings ||
    ball.play === "W" ||
    ball.play === 6 ||
    ball.play === 4 ||
    ball.freeHit ||
    (ball.play === 0 && ball.previous === 0) ||
    (ball.target != null && ball.legalBalls >= 108)
  )
    return 1;
  return ball.seq % 3;
}
export function facts(balls: Delivery[]) {
  const last = balls.at(-1);
  if (!last?.endInnings) throw Error("Incomplete innings");
  const batting = new Map<string, number>(),
    bowling = new Map<string, number>(),
    totals = new Map<number, number>();
  let boundaries = 0;
  for (const b of balls) {
    batting.set(
      b.batter.name,
      (batting.get(b.batter.name) ?? 0) +
        (typeof b.play === "number" ? b.play : 0),
    );
    bowling.set(
      b.bowler.name,
      (bowling.get(b.bowler.name) ?? 0) + Number(b.wicket),
    );
    totals.set(b.over, (totals.get(b.over) ?? 0) + b.runs);
    if (b.play === 4 || b.play === 6) boundaries++;
  }
  function best<T>(m: Map<T, number>) {
    return [...m].sort((a, b) => b[1] - a[1])[0]!;
  }
  const [batter, runs] = best(batting),
    [bowler, wickets] = best(bowling),
    [over, total] = best(totals);
  const options = [
    batter + " led the batting with " + runs + " runs.",
    "Over " + over + " produced " + total + " runs.",
    boundaries + " boundaries were hit.",
  ];
  if (wickets)
    options.push(
      bowler + " took " + wickets + (wickets === 1 ? " wicket." : " wickets."),
    );
  return {
    score:
      "Final score " +
      last.score +
      "/" +
      last.wickets +
      " in " +
      overs(last.legalBalls) +
      " overs.",
    options,
  };
}
