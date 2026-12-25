import { describe, it, expect } from "vitest";
import {
  advance,
  initial,
  scorecard,
  overs,
  type Teams,
  type Play,
  type Game,
} from "../src/cricket/engine.js";
const teams = [0, 1].map((id) => ({
  id,
  name: String(id),
  players: Array.from({ length: 11 }, (_, index) => ({
    id: index,
    name: String(index),
  })),
})) as Teams;
const play = (...plays: Play[]) =>
  plays.reduce<Game>((game, p) => advance(game, p).game, initial());
const outs = Array<Play>(10).fill("W");
const dots = (n: number) => Array<Play>(n).fill(0);
describe("T20 fixtures", () => {
  it("does not mutate input; same seed and restored JSON produce identical events", () => {
    let g = initial(0);
    for (let k = 0; k < 350; k++) {
      const saved = JSON.stringify(g),
        actual = advance(g);
      expect(JSON.stringify(g)).toBe(saved);
      expect(advance(JSON.parse(saved))).toEqual(actual);
      g = actual.game;
    }
  });
  it("scores all run types and attributes extras", () => {
    const g = play("Wd", "Nb", "Wd", 4, "B", "Lb", 1, 3, 6);
    const i = g.innings[0]!;
    expect(i).toMatchObject({
      runs: 19,
      legalBalls: 6,
      striker: 1,
      extras: { Wd: 2, Nb: 1, B: 1, Lb: 1 },
    });
    expect(i.bowling[0]).toEqual({ runs: 17, balls: 6, wickets: 0 });
    expect(i.batting[0]).toMatchObject({ runs: 11, fours: 1, sixes: 1 });
  });
  it("protects a free hit through successive extras", () => {
    const g = play("Nb", "Wd", "Nb");
    expect(() => advance(g, "W")).toThrow();
    expect(advance(g, 0).game.innings[0]?.freeHit).toBe(false);
  });
  it("rotates once for an odd run and again at over end", () => {
    expect(play(1).innings[0]?.striker).toBe(1);
    expect(play(...dots(5), 1).innings[0]?.striker).toBe(0);
    expect(play(...dots(5), "W").innings[0]).toMatchObject({
      striker: 1,
      partner: 2,
      wickets: 1,
    });
  });
  it("uses legal balls for rates at 1.1 overs", () => {
    const g = play(6, 4, 2, 2, ...dots(3));
    const i = scorecard(g, teams).innings[0]!;
    expect(i).toMatchObject({ overs: "1.1", currentRunRate: 12 });
    expect(i.batting[0]?.strikeRate).toBe(233.33);
    expect(i.bowling[0]?.economy).toBe(14);
    expect(i.bowling[1]?.current).toBe(true);
    expect(overs(119)).toBe("19.5");
  });
  it("rotates five bowlers through exactly 20 overs", () => {
    const g = play(...dots(119), "Wd", "Nb", 0);
    expect(g.innings).toHaveLength(2);
    expect(g.innings[0]?.bowling.map((b) => b.balls)).toEqual([
      24, 24, 24, 24, 24,
    ]);
    expect(scorecard(g, teams).innings[1]).toMatchObject({
      target: 3,
      requiredRunRate: 0.15,
      currentRunRate: null,
    });
  });
  it("replaces dismissed batters and ends at ten", () => {
    const g = play(...outs);
    expect(g.innings[0]?.batting.filter((b) => b.out)).toHaveLength(10);
    expect(g.innings[1]?.striker).toBe(0);
  });
  it.each(["Nb", "Wd"] as const)("wins on %s without a legal ball", (p) => {
    const g = play(...outs, p);
    expect(g.result).toBe("away");
    expect(g.innings[1]?.legalBalls).toBe(0);
  });
  it("ends at winning run but credits a full boundary", () => {
    expect(play(...outs, 3).innings[1]?.runs).toBe(1);
    expect(play(...outs, 6).innings[1]?.runs).toBe(6);
  });
  it("resolves ties and defenses and resets only on the next delivery", () => {
    const g = play(...outs, ...outs);
    expect(g.result).toBe("tie");
    expect(play(1, ...outs, ...outs).result).toBe("home");
    expect(advance(g, 4).event).toMatchObject({
      cycle: 2,
      innings: 1,
      score: 4,
      over: 1,
    });
  });
  it("conserves runs, balls and wickets across 20 seeded matches", () => {
    for (let seed = 1; seed <= 20; seed++) {
      let g = initial(seed);
      for (let k = 0; k < 500 && !g.result; k++) g = advance(g).game;
      expect(g.result).toBeTruthy();
      for (const i of g.innings) {
        expect(
          i.batting.reduce((s, b) => s + b.runs, 0) +
            Object.values(i.extras).reduce((a, b) => a + b, 0),
        ).toBe(i.runs);
        expect(
          i.bowling.reduce((s, b) => s + b.runs, 0) + i.extras.B + i.extras.Lb,
        ).toBe(i.runs);
        expect(i.bowling.reduce((s, b) => s + b.wickets, 0)).toBe(i.wickets);
        expect(i.batting.reduce((s, b) => s + b.balls, 0)).toBe(i.legalBalls);
      }
    }
  });
});
