import { z } from "zod";
import { responseSchema, type Moderator } from "./moderation.js";
import type { Config } from "../config.js";

import { instruction } from "./moderation.js";
const envelope = z.object({
  candidates: z
    .array(
      z.object({
        finishReason: z.literal("STOP"),
        content: z.object({
          parts: z.array(
            z.object({ text: z.string(), thought: z.boolean().optional() }),
          ),
        }),
      }),
    )
    .length(1),
});
type Settings = Pick<Config, "GEMINI_API_KEY" | "GEMINI_MODEL">;
export function modelUrl(model: string) {
  if (!/^gemini-[a-z0-9.-]+$/.test(model)) throw Error("Invalid Gemini model");
  return "https://generativelanguage.googleapis.com/v1beta/models/" + model;
}
export function gemini(
  config: Settings,
  request: typeof fetch = fetch,
): Moderator {
  let busy = 0;
  return async (text) => {
    const { GEMINI_API_KEY: key, GEMINI_MODEL: model } = config;
    if (!key || !model || busy >= 8) throw Error("Moderation unavailable");
    busy++;
    try {
      const response = await request(modelUrl(model) + ":generateContent", {
        method: "POST",
        redirect: "error",
        signal: AbortSignal.timeout(7000),
        headers: { "x-goog-api-key": key, "content-type": "application/json" },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: instruction }] },
          contents: [
            { role: "user", parts: [{ text: JSON.stringify({ text }) }] },
          ],
          generationConfig: {
            responseMimeType: "application/json",
            responseSchema,
            maxOutputTokens: 512,
          },
        }),
      });
      if (!response.ok) {
        await response.body?.cancel();
        throw Error("Gemini HTTP " + response.status);
      }
      const body = await response.json();
      if (
        body?.promptFeedback?.blockReason === "SAFETY" ||
        body?.candidates?.[0]?.finishReason === "SAFETY"
      )
        return {
          allowed: false,
          category: "abuse",
          reason: "Provider safety block",
        };
      const parts = envelope.parse(body).candidates[0]!.content.parts;
      return JSON.parse(
        parts
          .filter((p) => !p.thought)
          .map((p) => p.text)
          .join(""),
      );
    } finally {
      busy--;
    }
  };
}
