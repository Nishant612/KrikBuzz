export type Play = 0 | 1 | 2 | 3 | 4 | 6 | "W" | "Wd" | "Nb" | "B" | "Lb";
export const overs = (balls: number) =>
  Math.floor(balls / 6) + "." + (balls % 6);
const rate = (runs: number, balls: number, scale = 6) =>
  balls ? Number(((runs * scale) / balls).toFixed(2)) : null;

function innings() {
  return {
    runs: 0,
    wickets: 0,
    legalBalls: 0,
    striker: 0,
    partner: 1,
    freeHit: false,
    extras: { Wd: 0, Nb: 0, B: 0, Lb: 0 },
    batting: Array.from({ length: 11 }, () => ({
      runs: 0,
      balls: 0,
      fours: 0,
      sixes: 0,
      out: false,
    })),
    bowling: Array.from({ length: 5 }, () => ({
      runs: 0,
      balls: 0,
      wickets: 0,
    })),
    recent: [] as Play[],
  };
}
export function initial(seed = 20261223, cycle = 1) {
  return {
    seed: seed >>> 0,
    cycle,
    innings: [innings()],
    result: null as null | "tie" | "home" | "away",
  };
}
export type Game = ReturnType<typeof initial>;
export type Team = {
  id: number;
  name: string;
  players: { id: number; name: string }[];
};
export type Teams = [Team, Team];
const weights: Play[] = [
  0,
  0,
  0,
  0,
  0,
  0,
  0,
  1,
  1,
  1,
  1,
  1,
  1,
  1,
  1,
  1,
  1,
  2,
  2,
  2,
  3,
  4,
  4,
  4,
  4,
  6,
  6,
  "W",
  "W",
  "Wd",
  "Nb",
  "B",
  "Lb",
];
export function advance(previous: Game, fixture?: Play) {
  const game = previous.result
    ? initial(previous.seed, previous.cycle + 1)
    : structuredClone(previous);
  const n = game.innings.length;
  const i = game.innings[n - 1]!;
  const over = Math.floor(i.legalBalls / 6) + 1;
  const bowler = (over - 1) % 5;
  const batter = i.striker;
  const bat = i.batting[batter]!,
    bowl = i.bowling[bowler]!;
  const target = n === 2 ? game.innings[0]!.runs + 1 : null;
  game.seed = (Math.imul(1664525, game.seed) + 1013904223) >>> 0;
  let play =
    fixture ?? weights[Math.floor((game.seed / 4294967296) * weights.length)]!;
  if (!weights.includes(play)) throw Error("Unsupported delivery");
  if (i.freeHit && play === "W") {
    if (fixture) throw Error("Bowled on free hit");
    play = 0;
  }
  // A completed run ends a chase immediately. Boundaries retain their full value.
  if (
    target !== null &&
    typeof play === "number" &&
    play < 4 &&
    play > target - i.runs
  )
    play = (target - i.runs) as 1 | 2;
  const legal = play !== "Wd" && play !== "Nb";
  const runs = typeof play === "number" ? play : play === "W" ? 0 : 1;
  const wicket = play === "W";
  const freeHit = i.freeHit;
  if (legal) {
    i.legalBalls++;
    bowl.balls++;
    bat.balls++;
    i.freeHit = false;
  }
  if (play === "Nb") i.freeHit = true;
  if (typeof play === "number") {
    bat.runs += runs;
    if (play === 4) bat.fours++;
    if (play === 6) bat.sixes++;
  } else if (play !== "W") i.extras[play]++;
  if (play !== "B" && play !== "Lb") bowl.runs += runs;
  i.runs += runs;
  i.recent = [...i.recent.slice(-11), play];
  if (wicket) {
    bat.out = true;
    i.wickets++;
    bowl.wickets++;
  }
  const endOver = legal && i.legalBalls % 6 === 0;
  const endInnings =
    i.legalBalls === 120 ||
    i.wickets === 10 ||
    (target !== null && i.runs >= target);
  if (!endInnings) {
    if (wicket) i.striker = i.wickets + 1;
    if ((legal && runs % 2 === 1) !== endOver)
      [i.striker, i.partner] = [i.partner, i.striker];
  } else if (target === null) game.innings.push(innings());
  else
    game.result =
      i.runs >= target ? "away" : i.runs === target - 1 ? "tie" : "home";
  return {
    game,
    event: {
      cycle: game.cycle,
      innings: n,
      over,
      batter,
      bowler,
      play,
      runs,
      wicket,
      legal,
      freeHit,
      endOver,
      endInnings,
      score: i.runs,
      wickets: i.wickets,
      legalBalls: i.legalBalls,
      result: game.result,
    },
  };
}
export function scorecard(game: Game, teams: Teams) {
  return {
    cycle: game.cycle,
    result: game.result,
    innings: game.innings.map((i, k) => {
      const batting = teams[k]!,
        bowling = teams[1 - k]!,
        target = k ? game.innings[0]!.runs + 1 : null;
      const closed = !!game.result || k < game.innings.length - 1;
      const remaining = 120 - i.legalBalls;
      return {
        number: k + 1,
        team: batting.name,
        runs: i.runs,
        wickets: i.wickets,
        legalBalls: i.legalBalls,
        overs: overs(i.legalBalls),
        currentRunRate: rate(i.runs, i.legalBalls),
        target,
        requiredRunRate:
          target !== null && !closed ? rate(target - i.runs, remaining) : null,
        ballsRemaining: remaining,
        extras: i.extras,
        recent: i.recent,
        freeHit: !closed && i.freeHit,
        batting: i.batting.map((b, index) => ({
          ...batting.players[index],
          ...b,
          strikeRate: rate(b.runs, b.balls, 100),
          status: b.out
            ? "out"
            : index > i.wickets + 1
              ? "yet_to_bat"
              : !closed && i.striker === index
                ? "striker"
                : "not_out",
        })),
        bowling: i.bowling.map((b, index) => ({
          ...bowling.players[index + 6],
          ...b,
          overs: overs(b.balls),
          economy: rate(b.runs, b.balls),
          current: !closed && Math.floor(i.legalBalls / 6) % 5 === index,
        })),
      };
    }),
  };
}
