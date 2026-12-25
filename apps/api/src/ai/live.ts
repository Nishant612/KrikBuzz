import { fallbackIndex, lines, type Delivery } from "./phrases.js";
import type { Game } from "../cricket/engine.js";

export type Tone = (ball: Delivery) => number | undefined;
export function liveCall<T extends Delivery & { innings: number }>(
  ball: T,
  state: Game,
  tone?: Tone,
) {
  // Direct replay/import tools may still submit unannotated historical balls.
  if (!tone) return ball;
  const context = {
    ...ball,
    previous: state.result
      ? null
      : (state.innings[ball.innings - 1]?.recent.at(-1) ?? null),
    target: ball.innings === 2 ? state.innings[0]!.runs + 1 : null,
  };
  const choice = tone(context);
  return {
    ...ball,
    commentary: lines(context)[choice ?? fallbackIndex(context)]!,
    commentarySource: choice == null ? "fallback" : "ai",
  };
}
