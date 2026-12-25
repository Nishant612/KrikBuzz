import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "./generated/client.js";
export function database(connectionString: string) {
  return new PrismaClient({
    adapter: new PrismaPg({ max: 3, connectionString, connectionTimeoutMillis: 8000 }),
    log: [],
  });
}
