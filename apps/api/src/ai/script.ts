import { z } from "zod";
import { callsFor, situation, type Delivery } from "./phrases.js";
import { overs } from "../cricket/engine.js";

// Compose a broadcast sentence from verified clauses. The model controls wording,
// rhythm and emphasis. It cannot introduce a player, statistic or shot location.
export function scenes(balls: Delivery[]) {
  return balls.map((b) => ({
    calls: callsFor(b),
    endings: [
      b.score + "/" + b.wickets + ".",
      b.score + "/" + b.wickets + " after " + overs(b.legalBalls) + " overs.",
    ],
    context: situation(b),
    lead: b.wicket
      ? ["", "What a moment! ", "Gone! "]
      : b.play === 4 || b.play === 6
        ? ["", "What a shot! ", "Big hit! "]
        : b.play === 0
          ? ["", "Tight bowling! "]
          : [""],
  }));
}

export function compose(balls: Delivery[], value: unknown) {
  const lines = z
    .array(z.string().trim().max(400))
    .length(balls.length)
    .parse(value);
  return scenes(balls).map((scene, i) => {
    const text = lines[i]!.replace(/\s+/g, " ").replaceAll("’", "'");
    for (const lead of scene.lead)
      for (const call of scene.calls)
        for (const end of scene.endings) {
          const expected = [lead + call, scene.context, end]
            .filter(Boolean)
            .join(" ");
          if (text === expected.replaceAll("’", "'")) return expected;
        }
    throw Error("Unverified commentary");
  });
}
