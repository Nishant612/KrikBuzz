import { createHash } from "node:crypto";
import { decision, type Moderator } from "./moderation.js";
// Reuse only successful verdicts on identical input. Local vetoes and the
// per-user rate limiter still run for each attempted message.
export function cachedModerator(check: Moderator, clock = Date.now): Moderator {
  const cache = new Map<string, { until: number; value: unknown }>();
  const active = new Map<string, Promise<unknown>>();
  return async (text) => {
    const key = createHash("sha256").update(text, "utf16le").digest("hex");
    const saved = cache.get(key);
    if (saved && clock() < saved.until) return saved.value;
    const existing = active.get(key);
    if (existing) return existing;
    const pending = check(text)
      .then((raw) => {
        const value = decision.parse(raw);
        if (value.allowed) {
          if (cache.size >= 1024) cache.delete(cache.keys().next().value!);
          cache.set(key, { value, until: clock() + 6 * 3600000 });
        }
        return value;
      })
      .finally(() => active.delete(key));
    active.set(key, pending);
    return pending;
  };
}
