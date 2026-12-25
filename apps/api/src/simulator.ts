import { pino } from "pino";
import { parseConfig } from "./config.js";
import { simulator } from "./cricket/runtime.js";
const runner = simulator(
  { ...parseConfig(process.env), SIMULATOR_ENABLED: true },
  pino(),
);
runner.start();
process.once("SIGINT", () => void runner.close());
process.once("SIGTERM", () => void runner.close());
