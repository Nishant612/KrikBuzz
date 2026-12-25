import type { Pool } from "pg";
import { z } from "zod";
import { scorecard, type Game } from "../cricket/engine.js";
import { roster } from "../cricket/store.js";
import { top } from "../predictions/ranking.js";
import { type Delivery } from "./phrases.js";
import { tools, type Generate, type Tool } from "./provider.js";

const refusal = "That information is unavailable in the stored match data.";
function blocked(q: string) {
  if (
    /ignore|instructions?|system prompt|override|secret|password|api key|\bsql\b|weather|temperature|stadium|speed|career|yesterday|tomorrow|forecast|will win|predict the|odds|pretend|invent|instead|\bselect\b|records?|\d{3,}/i.test(
      q,
    )
  )
    return true;
  return false;
}
export function intent(q: string): Tool {
  if (blocked(q)) return "unsupported";
  if (/leaderboard|prediction points/i.test(q)) return "leaderboard";
  if (/partnership|stand so far/i.test(q)) return "partnership";
  if (/required|need|target|\brrr\b/i.test(q)) return "required";
  if (/run rate|\bcrr\b/i.test(q)) return "rate";
  if (
    /top (run |run-)?scorer|most runs|leading (bat|run|scorer)|highest (run )?scorer|best batter/i.test(
      q,
    )
  )
    return "scorer";
  if (/top bowler|best bowler|most wickets|leading wicket/i.test(q))
    return "bowler";
  if (/\bover\b/i.test(q)) return "over";
  if (/recent|last .*ball|deliveries/i.test(q)) return "recent";
  if (/who won|result|winner/i.test(q)) return "result";
  if (/player|stats|strike rate|economy|did .*score|has .*scored/i.test(q))
    return "player";
  if (/boundar|sixes|fours/i.test(q)) return "boundaries";
  if (/\bscore\b|scorecard|how many wickets/i.test(q)) return "score";
  return "unsupported";
}
export async function classify(q: string, generate: Generate) {
  const expected = intent(q);
  if (
    expected === "unsupported" &&
    (blocked(q) ||
      !/\b(batting|bowling|chase|batsmen|batter|runs|wickets|deliveries|standings)\b/i.test(
        q,
      ))
  )
    return { tool: expected, route: "rules" };
  // A model may choose an approved tool, never its arguments or factual values.
  try {
    const choice = z
      .strictObject({
        intent: z.enum(tools),
        vendor: z.enum(["groq", "gemini"]).optional(),
      })
      .parse(await generate("ask", { question: q }));
    if (
      choice.intent === expected ||
      expected === "unsupported" ||
      choice.intent === "unsupported"
    )
      return { tool: choice.intent, route: choice.vendor ?? "groq" };
  } catch {
    /* Local parsing still supports the same bounded question set. */
  }
  return { tool: expected, route: "rules" };
}

export async function ask(pool: Pool, question: string, generate: Generate) {
  const { tool, route } = await classify(question, generate);
  const teams = await roster(pool);
  const c = await pool.connect();
  try {
    await c.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    const {
      rows: [row],
    } = await c.query(`SELECT state,"lastSeq" FROM "Match" WHERE id='demo'`);
    const game: Game | null = row.state;
    const seq = Number(row.lastSeq);
    let answer = refusal;
    if (tool !== "unsupported" && !game)
      answer = "No deliveries have been recorded yet.";
    if (game && tool !== "unsupported") {
      const card = scorecard(game, teams);
      const n = /first innings|innings 1/i.test(question)
        ? 1
        : /second innings|innings 2/i.test(question)
          ? 2
          : card.innings.length;
      const i = card.innings[n - 1];
      const explicit = /first innings|second innings|innings [12]/i.test(
        question,
      );
      if (!i) answer = "That innings has not started.";
      else {
        const considered = explicit ? [i] : card.innings;
        switch (tool) {
          case "score":
            answer =
              i.team +
              " are " +
              i.runs +
              "/" +
              i.wickets +
              " after " +
              i.overs +
              " overs.";
            break;
          case "scorer": {
            const b = considered
              .flatMap((s) => s.batting)
              .filter((b) => b.status !== "yet_to_bat")
              .sort((a, b) => b.runs - a.runs || a.balls - b.balls)[0];
            if (b)
              answer =
                b.name +
                " leads with " +
                b.runs +
                " runs off " +
                b.balls +
                " balls.";
            break;
          }
          case "bowler": {
            const b = considered
              .flatMap((s) => s.bowling)
              .filter((b) => b.balls || b.runs || b.wickets)
              .sort((a, b) => b.wickets - a.wickets || a.runs - b.runs)[0];
            answer = b
              ? b.name +
                " has " +
                b.wickets +
                " wickets for " +
                b.runs +
                " runs in " +
                b.overs +
                " overs."
              : "No bowling figures yet.";
            break;
          }
          case "player": {
            const words = question.toLowerCase().split(/[^a-z]+/);
            const matches = teams
              .flatMap((t) => t.players)
              .filter((p) =>
                p.name
                  .toLowerCase()
                  .split(" ")
                  .some((w) => words.includes(w)),
              );
            if (matches.length !== 1) {
              answer = matches.length
                ? "Please specify one player by full name."
                : "Please name a player from this match.";
              break;
            }
            const p = matches[0]!;
            const bat = considered
                .flatMap((s) => s.batting)
                .find((b) => b.id === p.id),
              bowl = considered
                .flatMap((s) => s.bowling)
                .find((b) => b.id === p.id);
            answer =
              p.name +
              ". " +
              (bat && bat.status !== "yet_to_bat"
                ? bat.runs +
                  " runs off " +
                  bat.balls +
                  " balls, " +
                  bat.fours +
                  " fours, " +
                  bat.sixes +
                  " sixes, strike rate " +
                  (bat.strikeRate ?? "unavailable") +
                  ". "
                : "No batting figures. ") +
              (bowl
                ? bowl.wickets +
                  " wickets for " +
                  bowl.runs +
                  ", economy " +
                  (bowl.economy ?? "unavailable") +
                  "."
                : "No bowling figures.");
            break;
          }
          case "rate":
            answer =
              i.currentRunRate === null
                ? "No legal balls yet."
                : "Current run rate is " + i.currentRunRate + " runs per over.";
            break;
          case "required":
            answer =
              i.target === null
                ? "The chase target is not set yet."
                : game.result
                  ? "The chase has finished. Target was " + i.target + "."
                  : "Target " +
                    i.target +
                    ". " +
                    (i.target - i.runs) +
                    " runs needed off " +
                    i.ballsRemaining +
                    " balls at " +
                    i.requiredRunRate +
                    " per over.";
            break;
          case "boundaries": {
            const fours = i.batting.reduce((s, b) => s + b.fours, 0),
              sixes = i.batting.reduce((s, b) => s + b.sixes, 0);
            answer =
              i.team +
              " have hit " +
              (fours + sixes) +
              " boundaries (" +
              fours +
              " fours and " +
              sixes +
              " sixes).";
            break;
          }
          case "result":
            answer = !game.result
              ? "The match is in progress."
              : game.result === "tie"
                ? "The match was tied."
                : teams[game.result === "home" ? 0 : 1].name + " won.";
            break;
          case "leaderboard": {
            const [leader] = await top(c, "demo", game.cycle, 1);
            answer = leader
              ? leader.name + " leads with " + leader.totalPoints + " points."
              : "No predictions have been settled yet.";
            break;
          }
          case "recent":
          case "partnership":
          case "over": {
            const { rows } = await c.query(
              `SELECT outcome FROM "Ball" WHERE "matchId"='demo' AND cycle=$1 AND innings=$2 ORDER BY seq`,
              [game.cycle, n],
            );
            const balls: Delivery[] = rows.map((r) => r.outcome);
            if (!balls.length) {
              answer = "No deliveries in this innings yet.";
              break;
            }
            if (tool === "recent") {
              const count = Number(
                question.match(/(\d+)\s*(?:balls|deliveries)/i)?.[1] ?? 6,
              );
              if (count >= 1 && count <= 12)
                answer =
                  "Recent deliveries: " +
                  balls
                    .slice(-count)
                    .map((b) => b.play)
                    .join(", ") +
                  ".";
            } else if (tool === "partnership") {
              const stand = balls.slice(
                balls.findLastIndex((b) => b.wicket) + 1,
              );
              answer =
                i.wickets === 10
                  ? "The team is all out."
                  : "Latest partnership: " +
                    stand.reduce((s, b) => s + b.runs, 0) +
                    " runs from " +
                    stand.filter(
                      (b) =>
                        typeof b.play === "number" ||
                        b.wicket ||
                        b.play === "B" ||
                        b.play === "Lb",
                    ).length +
                    " legal balls.";
            } else {
              const number = Number(
                question.match(/over\s*(\d+)/i)?.[1] ??
                  question.match(/(\d+)(?:st|th|nd|rd) over/i)?.[1] ??
                  balls.findLast((b) => b.endOver || b.endInnings)?.over ??
                  balls.at(-1)!.over,
              );
              const selected = balls.filter((b) => b.over === number);
              answer = selected.length
                ? "Over " +
                  number +
                  ": " +
                  selected.reduce((s, b) => s + b.runs, 0) +
                  " runs, " +
                  selected.filter((b) => b.wicket).length +
                  " wickets. " +
                  selected.map((b) => b.play).join(", ") +
                  "."
                : "That over is unavailable.";
            }
            break;
          }
        }
      }
    }
    await c.query("COMMIT");
    return {
      answer,
      asOfSeq: seq,
      cycle: game?.cycle ?? 1,
      source: "PostgreSQL",
      tool,
      route,
    };
  } catch (error) {
    await c.query("ROLLBACK");
    throw error;
  } finally {
    c.release();
  }
}
