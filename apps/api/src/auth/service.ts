import { SignJWT, jwtVerify } from "jose";
import { randomBytes } from "node:crypto";
import type { PrismaClient } from "../generated/client.js";
import type { Config } from "../config.js";
import { digest, verify } from "../password.js";
import { z } from "zod";
import type { signup, login } from "@krikbuzz/shared";

const select = { id: true, email: true, role: true, name: true } as const;
const issuer = "krikbuzz-api",
  audience = "krikbuzz";
export function accounts(db: PrismaClient, config: Config) {
  const key = new TextEncoder().encode(config.JWT_SECRET);
  const dummy = digest(randomBytes(32).toString("hex"));
  async function token(id: string) {
    return new SignJWT({})
      .setProtectedHeader({ alg: "HS256", typ: "JWT" })
      .setIssuer(issuer)
      .setAudience(audience)
      .setSubject(id)
      .setIssuedAt()
      .setExpirationTime(config.JWT_EXPIRES_IN)
      .sign(key);
  }
  return {
    async verified(
      id: string,
      email: string,
      name?: string,
      requestAdmin = false,
    ) {
      const existing = await db.user.findUnique({ where: { email }, select });
      if (existing && existing.id !== id) return null;
      const user =
        existing ??
        (await db.user.create({
          data: {
            id,
            email,
            name: name || "Fan " + id.slice(0, 6),
            adminRequested: requestAdmin,
            passwordHash: await digest(randomBytes(32).toString("hex")),
            role: "FAN",
          },
          select,
        }));
      if (existing && requestAdmin && existing.role === "FAN")
        await db.user.updateMany({
          where: { id, role: "FAN" },
          data: { adminRequested: true },
        });
      return { user, token: await token(user.id) };
    },
    async access(id: string) {
      return db.user.findUniqueOrThrow({
        where: { id },
        select: { ...select, adminRequested: true },
      });
    },
    async requestAdmin(id: string, requested: boolean) {
      await db.user.updateMany({
        where: { id, role: "FAN" },
        data: { adminRequested: requested },
      });
    },
    async members(email: string) {
      const users = await db.user.findMany({
        where: email ? { email } : { adminRequested: true },
        take: 50,
        orderBy: { createdAt: "asc" },
        select: { ...select, adminRequested: true },
      });
      return users.map((user) => ({
        ...user,
        protected: user.email === process.env.ADMIN_EMAIL?.trim().toLowerCase(),
      }));
    },
    async changeRole(
      actor: string,
      id: string,
      role: "FAN" | "ADMIN",
      expected: "FAN" | "ADMIN",
    ) {
      if (actor === id) return false;
      const owner = process.env.ADMIN_EMAIL?.trim().toLowerCase();
      const result = await db.user.updateMany({
        where: {
          id,
          role: expected,
          ...(owner ? { email: { not: owner } } : {}),
          ...(role === expected ? { adminRequested: true } : {}),
        },
        data: { role, adminRequested: false },
      });
      return result.count === 1;
    },
    async register(
      { email, password, name }: z.infer<typeof signup>,
      adminRequested = false,
    ) {
      const user = await db.user.create({
        data: {
          email,
          name,
          adminRequested,
          role: "FAN",
          passwordHash: await digest(password),
        },
        select,
      });
      return { user, token: await token(user.id) };
    },
    async authenticate({ email, password }: z.infer<typeof login>) {
      const row = await db.user.findUnique({
        where: { email },
        select: { ...select, passwordHash: true },
      });
      const valid = await verify(row?.passwordHash ?? (await dummy), password);
      if (!valid || !row) return null;
      const { id, name, role } = row;
      return { token: await token(id), user: { id, name, email, role } };
    },
    async current(header: string | undefined) {
      const bearer = /^Bearer ([^\s]+)$/i.exec(header ?? "")?.[1];
      if (!bearer) return null;
      const claims = await jwtVerify(bearer, key, {
        algorithms: ["HS256"],
        issuer,
        audience,
        typ: "JWT",
        requiredClaims: ["sub", "iat", "exp"],
      }).catch(() => null);
      const id = z.uuid().safeParse(claims?.payload.sub);
      if (!id.success) return null;
      return db.user.findUnique({ where: { id: id.data }, select });
    },
    async requestSimulation(adminId: string, matchId: string) {
      if (!(await db.match.findUnique({ where: { id: matchId } }))) return null;
      return db.simulationRequest.create({
        data: { adminId, matchId },
        select: { id: true },
      });
    },
  };
}
