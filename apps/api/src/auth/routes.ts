import { z } from "zod";
import { decodeJwt } from "jose";
import express, { type RequestHandler, type Response } from "express";
import { login, signup, paths } from "@krikbuzz/shared";
import type { accounts } from "./service.js";
import { Prisma } from "../generated/client.js";
type Accounts = ReturnType<typeof accounts>;
function reject(res: Response, status: number, error: string) {
  if (status === 401) res.set("WWW-Authenticate", "Bearer");
  res.status(status).json({ error });
}
export function routes(
  service: Accounts,
  limit: (ip: string) => Promise<number>,
): express.Router {
  const router = express.Router();
  const cookie = "kb_access";
  const cookieOptions = {
    httpOnly: true,
    sameSite: "strict" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/api",
  };
  // Web sessions require an explicit non-simple header. API clients keep bearer auth.
  router.use((req, res, next) => {
    if (req.get("X-Krikbuzz-Session") === "1") {
      res.locals.browser = true;
      if (!req.get("authorization")) {
        const token = req
          .get("cookie")
          ?.split(/;\s*/)
          .find((v) => v.startsWith(cookie + "="))
          ?.slice(cookie.length + 1);
        if (token) req.headers.authorization = "Bearer " + token;
      }
    }
    next();
  });
  function respond(
    res: Response,
    session: Awaited<ReturnType<Accounts["register"]>>,
    status = 200,
  ) {
    if (!res.locals.browser) {
      res.status(status).json(session);
      return;
    }
    const exp = decodeJwt(session.token).exp!;
    res.cookie(cookie, session.token, {
      ...cookieOptions,
      expires: new Date(exp * 1000),
    });
    res.status(status).json({ user: session.user });
  }
  router.post("/api/auth/logout", (_req, res) => {
    if (!res.locals.browser)
      return reject(res, 400, "Browser session required");
    res.clearCookie(cookie, cookieOptions).json({ ok: true });
  });
  const isOwner = (user: { role: string; email: string }) =>
    user.role === "ADMIN" &&
    user.email === process.env.ADMIN_EMAIL?.trim().toLowerCase();
  const owner: RequestHandler = (_req, res, next) => {
    if (!isOwner(res.locals.user))
      return reject(
        res,
        403,
        "Only the configured administrator can manage roles",
      );
    next();
  };
  const throttle: RequestHandler = async (req, res, next) => {
    const retry = await limit(req.ip ?? "unknown").catch(() => -1);
    if (retry < 0)
      return reject(res, 503, "Authentication temporarily unavailable");
    if (retry > 0) {
      res.set("Retry-After", String(retry));
      return reject(res, 429, "Too many attempts");
    }
    next();
  };
  const authenticated: RequestHandler = async (req, res, next) => {
    const user = await service.current(req.get("authorization"));
    if (!user) return reject(res, 401, "Authentication required");
    res.locals.user = user;
    next();
  };
  const admin: RequestHandler = (_req, res, next) => {
    if (res.locals.user?.role !== "ADMIN")
      return reject(res, 403, "Admin required");
    next();
  };
  const url = process.env.SUPABASE_URL,
    key = process.env.SUPABASE_PUBLISHABLE_KEY;
  const enabled = !!(
    url &&
    /^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(url) &&
    key?.startsWith("sb_publishable_")
  );
  router.get("/api/auth/options", (_req, res) => {
    res.json(
      enabled
        ? { url, key, google: process.env.SUPABASE_GOOGLE_ENABLED === "true" }
        : {},
    );
  });
  router.post("/api/auth/verified", throttle, async (req, res) => {
    if (!enabled || !url || !key)
      return reject(res, 503, "Verified sign-in is not configured");
    const bearer = req.get("authorization");
    if (!bearer?.startsWith("Bearer "))
      return reject(res, 401, "Sign in again");
    const result = await fetch(url + "/auth/v1/user", {
      redirect: "error",
      headers: { apikey: key, Authorization: bearer },
      signal: AbortSignal.timeout(8000),
    });
    if (!result.ok) return reject(res, 401, "Sign in again");
    const profile = await result.json();
    const email =
      typeof profile.email === "string"
        ? profile.email.toLowerCase().trim()
        : "";
    if (
      !profile.email_confirmed_at ||
      !email ||
      email.length > 254 ||
      !profile.id ||
      profile.is_anonymous
    )
      return reject(res, 401, "Verify your email first");
    const fields = z
      .strictObject({
        name: z.string().trim().min(1).max(80).optional(),
        requestAdmin: z.boolean().optional(),
      })
      .safeParse(req.body ?? {});
    if (!fields.success)
      return reject(res, 400, "Invalid registration details");
    const session = await service.verified(
      profile.id,
      email,
      fields.data.name,
      fields.data.requestAdmin,
    );
    if (!session)
      return reject(
        res,
        409,
        "This email already has a Krikbuzz account. Use your original password.",
      );
    respond(res, session);
  });
  router.post(
    [paths.signup, "/api/auth/signup-request"],
    throttle,
    async (req, res) => {
      const data = signup.safeParse(req.body);
      if (!data.success) return reject(res, 400, "Invalid signup");
      try {
        respond(
          res,
          await service.register(
            data.data,
            req.path === "/api/auth/signup-request",
          ),
          201,
        );
      } catch (error) {
        if (
          error instanceof Prisma.PrismaClientKnownRequestError &&
          error.code === "P2002"
        )
          return reject(res, 409, "Email already registered");
        throw error;
      }
    },
  );
  router.post(
    [paths.login, "/api/auth/login-request"],
    throttle,
    async (req, res) => {
      const data = login.safeParse(req.body);
      if (!data.success) return reject(res, 400, "Invalid login");
      const session = await service.authenticate(data.data);
      if (!session) return reject(res, 401, "Invalid credentials");
      if (req.path === "/api/auth/login-request" && session.user.role === "FAN")
        await service.requestAdmin(session.user.id, true);
      respond(res, session);
    },
  );
  router.get("/api/auth/access", authenticated, async (_req, res) => {
    res.json({
      ...(await service.access(res.locals.user.id)),
      owner: isOwner(res.locals.user),
    });
  });
  router.post("/api/auth/access", authenticated, throttle, async (req, res) => {
    const input = z
      .strictObject({ requested: z.boolean() })
      .safeParse(req.body);
    if (!input.success) return reject(res, 400, "Invalid request");
    await service.requestAdmin(res.locals.user.id, input.data.requested);
    res.json({
      ...(await service.access(res.locals.user.id)),
      owner: isOwner(res.locals.user),
    });
  });
  router.post("/api/admin/members", authenticated, owner, async (req, res) => {
    const input = z
      .strictObject({ email: z.union([z.literal(""), z.email().max(254)]) })
      .safeParse(req.body);
    if (!input.success) return reject(res, 400, "Enter a valid email");
    res.json(await service.members(input.data.email.toLowerCase()));
  });
  router.post(
    "/api/admin/role",
    authenticated,
    owner,
    throttle,
    async (req, res) => {
      const role = z.enum(["ADMIN", "FAN"]);
      const input = z
        .strictObject({ id: z.uuid(), role, expected: role })
        .safeParse(req.body);
      if (!input.success) return reject(res, 400, "Invalid role change");
      const data = input.data;
      if (
        !(await service.changeRole(
          res.locals.user.id,
          data.id,
          data.role,
          data.expected,
        ))
      )
        return reject(
          res,
          409,
          "Account protected or role already changed. Refresh and retry.",
        );
      res.json({ ok: true });
    },
  );
  router.get("/api/auth/me", authenticated, (_req, res) => {
    res.json({ user: res.locals.user });
  });
  router.post(paths.simulate, authenticated, admin, async (req, res) => {
    const result = await service.requestSimulation(
      res.locals.user.id,
      String(req.params.id),
    );
    if (!result) return reject(res, 404, "Match not found");
    res.status(202).json({ requestId: result.id, status: "pending" });
  });
  return router;
}
