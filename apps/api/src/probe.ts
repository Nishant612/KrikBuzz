import { parseConfig } from "./config.js";
import { infrastructure } from "./infra.js";
const infra = infrastructure(parseConfig(process.env));
try {
  if (!(await infra.ready())) throw new Error("Dependency probe failed");
  console.log("PostgreSQL SELECT 1 and Redis PING passed");
} finally {
  await infra.close();
}
