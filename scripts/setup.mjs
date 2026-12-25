import { randomBytes } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
let config = readFileSync(".env.example", "utf8");
for (const name of ["db_password", "redis_password", "jwt_secret"]) {
  config = config.replaceAll(
    "replace_" + name,
    randomBytes(32).toString("hex"),
  );
}
if (process.argv.includes("--ci")) {
  config = config
    .replace("ADMIN_EMAIL=", "ADMIN_EMAIL=ci@example.com")
    .replace(
      "ADMIN_PASSWORD=",
      "ADMIN_PASSWORD=" + randomBytes(32).toString("hex"),
    );
}
writeFileSync(".env", config, { flag: "wx", mode: 0o600 });
