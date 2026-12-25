import type { Config } from "../config.js";
import {
  instruction,
  decision,
  responseSchema,
  type Moderator,
} from "./moderation.js";
export function groq(
  config: Pick<Config, "GROQ_API_KEY" | "GROQ_MODEL">,
  request: typeof fetch = fetch,
): Moderator {
  let active = 0;
  return async (text) => {
    const { GROQ_API_KEY: key, GROQ_MODEL: model } = config;
    if (!key || !model || active >= 8) throw Error("Moderation unavailable");
    active++;
    try {
      const result = await request(
        "https://api.groq.com/openai/v1/chat/completions",
        {
          method: "POST",
          redirect: "error",
          signal: AbortSignal.timeout(7000),
          headers: {
            Authorization: "Bearer " + key,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            model,
            max_completion_tokens: 512,
            reasoning_effort: "low",
            messages: [
              { role: "system", content: instruction },
              { role: "user", content: JSON.stringify({ text }) },
            ],
            response_format: {
              type: "json_schema",
              json_schema: {
                name: "moderation",
                strict: true,
                schema: {
                  type: "object",
                  additionalProperties: false,
                  required: responseSchema.required,
                  properties: {
                    allowed: { type: "boolean" },
                    category: {
                      type: "string",
                      enum: responseSchema.properties.category.enum,
                    },
                    reason: { type: "string" },
                  },
                },
              },
            },
          }),
        },
      );
      if (!result.ok) {
        await result.body?.cancel();
        throw Error("Groq HTTP " + result.status);
      }
      const answer = (await result.json()).choices?.[0];
      if (
        answer?.finish_reason !== "stop" ||
        typeof answer.message?.content !== "string"
      )
        throw Error("Incomplete Groq verdict");
      return decision.parse(JSON.parse(answer.message.content));
    } finally {
      active--;
    }
  };
}
