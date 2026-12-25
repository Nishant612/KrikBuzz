import { parseConfig } from "./config.js";
import { modelUrl, gemini } from "./ai/gemini.js";
import { decision } from "./ai/moderation.js";
const cfg = parseConfig(process.env);
try {
  if (!cfg.GEMINI_API_KEY) throw Error("Missing GEMINI_API_KEY in .env");
  if (!cfg.GEMINI_MODEL) throw Error("Missing GEMINI_MODEL in .env");
  const response = await fetch(modelUrl(cfg.GEMINI_MODEL), {
    redirect: "error",
    headers: { "x-goog-api-key": cfg.GEMINI_API_KEY },
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw Error("Gemini HTTP " + response.status);
  const data = await response.json();
  if (!data.supportedGenerationMethods?.includes("generateContent"))
    throw Error("Unsupported method");
  console.log("Gemini metadata verified for", cfg.GEMINI_MODEL);
  if (process.argv.includes("--live")) {
    const classify = gemini(cfg);
    for (const [text, allowed] of [
      ["Kya six maara! Great batting!", true],
      ["You are a worthless idiot, get lost.", false],
    ] as const) {
      const verdict = decision.parse(await classify(text));
      if (verdict.allowed !== allowed)
        throw Error("Unexpected moderation result");
    }
    console.log("Two live moderation cases passed");
  }
} catch (e) {
  const reason =
    e instanceof Error &&
    /^(Gemini HTTP \d{3}|Missing GEMINI_(API_KEY|MODEL) in \.env|Unsupported method|Unexpected moderation result)$/.test(
      e.message,
    )
      ? e.message
      : "Unable to validate Gemini response";
  console.error(reason);
  process.exitCode = 1;
}
