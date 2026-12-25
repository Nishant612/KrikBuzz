import { parseConfig } from "../apps/api/dist/config.js";
const config = parseConfig(process.env);
const issues = [];
if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(process.env.ADMIN_EMAIL ?? ""))
  issues.push("ADMIN_EMAIL");
if (
  (process.env.ADMIN_PASSWORD?.trim().length ?? 0) < 12 ||
  process.env.ADMIN_PASSWORD.length > 128
)
  issues.push("ADMIN_PASSWORD");
for (const [name, url] of [
  ["POSTGRES_PASSWORD", config.DATABASE_URL],
  ["POSTGRES_PASSWORD", config.DIRECT_URL],
  ["REDIS_PASSWORD", config.REDIS_URL],
]) {
  if (!["localhost", "127.0.0.1", "[::1]"].includes(new URL(url).hostname)) continue;
  if (
    !process.env[name] ||
    decodeURIComponent(new URL(url).password) !== process.env[name]
  )
    issues.push(name);
}
if (issues.length) {
  console.error(
    "Missing or inconsistent fields: " + [...new Set(issues)].join(", "),
  );
  process.exitCode = 1;
} else
  console.log(
    "Phase 1 configuration present. Credentials were not printed.",
  );
