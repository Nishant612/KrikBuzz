import { randomBytes } from "node:crypto";
import { writeFileSync } from "node:fs";
const secret = () => randomBytes(32).toString("hex");
const lines = [
  "SITE_ADDRESS=:80",
  "PUBLIC_ORIGIN=http://127.0.0.1:8090",
  "HTTP_BIND=127.0.0.1:8090",
  "HTTPS_BIND=127.0.0.1:8443",
  "RELEASE_TAG=local",
  "RELEASE_ADMIN_EMAIL=admin@example.test",
  ...[
    "DB_PASS",
    "RUNTIME_PASS",
    "CACHE_PASS",
    "SIGNING_SECRET",
    "RELEASE_ADMIN_PASSWORD",
  ].map((k) => k + "=" + secret()),
  "RELEASE_GROQ_ENABLED=false",
  "RELEASE_GROQ_KEY=",
  "RELEASE_PUSH_PRIVATE=",
  "RELEASE_PUSH_PUBLIC=",
  "RELEASE_PUSH_SUBJECT=",
];
writeFileSync(".env.release", lines.join("\n") + "\n", {
  mode: 0o600,
  flag: "wx",
});
console.log("Generated private .env.release for loopback staging.");
