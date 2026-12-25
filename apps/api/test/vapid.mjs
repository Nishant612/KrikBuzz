import { readFileSync, writeFileSync } from "node:fs";
import { generateVAPIDKeys } from "web-push";
import { parseEnv } from "node:util";
const path = ".env";
let raw = readFileSync(path, "utf8");
const env = parseEnv(raw);
if (env.VAPID_PUBLIC_KEY || env.VAPID_PRIVATE_KEY)
  throw Error(
    "Existing VAPID settings preserved. Supply a matching pair or clear both to rotate deliberately.",
  );
const pair = generateVAPIDKeys();
for (const [key, value] of Object.entries({
  VAPID_PUBLIC_KEY: pair.publicKey,
  VAPID_PRIVATE_KEY: pair.privateKey,
  VAPID_SUBJECT: env.VAPID_SUBJECT || "https://localhost:4173",
})) {
  const line = new RegExp("^" + key + "=[^\\r\\n]*", "m");
  raw = line.test(raw)
    ? raw.replace(line, () => key + "=" + value)
    : raw + "\n" + key + "=" + value + "\n";
}
writeFileSync(path, raw, { mode: 0o600 });
console.log("VAPID pair saved locally. Restart API and worker.");

