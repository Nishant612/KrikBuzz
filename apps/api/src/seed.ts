import { database } from "./db.js";
import { digest, verify } from "./password.js";
import { signup } from "@krikbuzz/shared";
import { parseConfig } from "./config.js";
const input = signup.safeParse({
  email: process.env.ADMIN_EMAIL,
  password: process.env.ADMIN_PASSWORD,
  name: "Match administrator",
});
if (!input.success || input.data.password.trim().length < 12)
  throw new Error("Set ADMIN_EMAIL and ADMIN_PASSWORD (12 or more characters)");
const db = database(parseConfig(process.env).DATABASE_URL);
try {
  const { email, password, name } = input.data;
  const existing = await db.user.findUnique({ where: { email } });
  if (existing) {
    if (
      existing.role !== "ADMIN" ||
      !(await verify(existing.passwordHash, password))
    )
      throw new Error();
  } else {
    await db.user.create({
      data: {
        email,
        name,
        passwordHash: await digest(password),
        role: "ADMIN",
      },
    });
  }
  console.log("Admin seed verified");
} catch {
  console.error(
    "Admin seed failed. Check database access and existing account ownership or password. No account was overwritten.",
  );
  process.exitCode = 1;
} finally {
  await db.$disconnect();
}
