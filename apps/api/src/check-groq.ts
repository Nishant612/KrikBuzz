import { parseConfig } from "./config.js";
import { groq } from "./ai/groq.js";
import { decision } from "./ai/moderation.js";
const cfg = parseConfig(process.env);
try {
  if (cfg.AI_PROVIDER !== "groq" || !cfg.GROQ_API_KEY || !cfg.GROQ_MODEL)
    throw Error();
  const response = await fetch("https://api.groq.com/openai/v1/models", {
    headers: { Authorization: "Bearer " + cfg.GROQ_API_KEY },
    redirect: "error",
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw Error("Groq HTTP " + response.status);
  if (
    !(await response.json()).data.some(
      (m: { id: string }) => m.id === cfg.GROQ_MODEL,
    )
  )
    throw Error();
  console.log("Groq key and configured model verified");
  if (process.argv.includes("--live")) {
    const classify = groq(cfg);
    for (const [text, expected] of [
      ["Kya six maara! Great batting!", true],
      ["You are a worthless idiot, get lost.", false],
    ] as const) {
      const verdict = decision.parse(await classify(text));
      if (verdict.allowed !== expected) throw Error();
      console.log("PASS", expected ? "banter allowed" : "abuse rejected");
    }
  }
} catch (e) {
  console.error(
    e instanceof Error && /^Groq HTTP \d{3}$/.test(e.message)
      ? e.message
      : "Groq configuration or verdict check failed",
  );
  process.exitCode = 1;
}
