import { it, expect } from "vitest";
import { groq } from "../src/ai/groq.js";
const config = { GROQ_API_KEY: "fixture", GROQ_MODEL: "openai/gpt-oss-20b" };
it("uses strict structured Groq output and isolates the message", async () => {
  const verdict = { allowed: true, category: "safe", reason: "banter" };
  const classify = groq(config, async (url, init) => {
    expect(String(url)).toBe("https://api.groq.com/openai/v1/chat/completions");
    expect(new Headers(init?.headers).get("authorization")).toBe(
      "Bearer fixture",
    );
    const payload = JSON.parse(String(init?.body));
    expect(payload.response_format.json_schema.strict).toBe(true);
    expect(JSON.parse(payload.messages[1].content)).toEqual({
      text: "Great shot!",
    });
    return Response.json({
      choices: [
        {
          finish_reason: "stop",
          message: { content: JSON.stringify(verdict) },
        },
      ],
    });
  });
  expect(await classify("Great shot!")).toEqual(verdict);
});
it("fails closed on quota errors and malformed decisions", async () => {
  await expect(
    groq(config, async () => new Response(null, { status: 429 }))("test"),
  ).rejects.toThrow();
  await expect(
    groq(config, async () =>
      Response.json({
        choices: [{ finish_reason: "stop", message: { content: "{}" } }],
      }),
    )("test"),
  ).rejects.toThrow();
});
