import { Router } from "express";
import { z } from "zod";
import { rateLimit } from "express-rate-limit";
import { env } from "../config/env.js";
import { authenticate } from "../middleware/auth.js";
import { asyncRoute, ok } from "../lib/http.js";
import { badRequest, forbidden } from "../lib/errors.js";
import { login, registerTenant, rotateRefreshToken, revokeRefreshToken } from "../services/auth-service.js";
import { withTenant } from "../db/pool.js";

const router = Router();
const loginLimiter = rateLimit({ windowMs: 15 * 60_000, limit: 10, standardHeaders: "draft-7", legacyHeaders: false });
const registerSchema = z.object({ organisationName: z.string().trim().min(2).max(120), email: z.string().trim().email().max(254), password: z.string().min(12).max(128) });
const loginSchema = z.object({ email: z.string().trim().email().max(254), password: z.string().min(1).max(128) });

function setSessionCookies(res, session) {
  const common = { secure: env.COOKIE_SECURE, sameSite: "strict" };
  res.cookie("marginos_refresh", session.refreshToken, { ...common, httpOnly: true, path: "/api/v1/auth", maxAge: env.REFRESH_TOKEN_TTL_DAYS * 86_400_000 });
  res.cookie("marginos_csrf", session.csrfToken, { ...common, httpOnly: false, path: "/", maxAge: env.REFRESH_TOKEN_TTL_DAYS * 86_400_000 });
}
function clearSessionCookies(res) {
  const common = { secure: env.COOKIE_SECURE, sameSite: "strict" };
  res.clearCookie("marginos_refresh", { ...common, httpOnly: true, path: "/api/v1/auth" });
  res.clearCookie("marginos_csrf", { ...common, path: "/" });
}

router.post("/register", asyncRoute(async (req, res) => {
  if (!env.ALLOW_SIGNUP) throw forbidden("Self-service organisation creation is disabled");
  const parsed = registerSchema.safeParse(req.body);
  if (!parsed.success) throw badRequest("Invalid registration data", parsed.error.flatten());
  await registerTenant({ name: parsed.data.organisationName, email: parsed.data.email, password: parsed.data.password, requestId: req.requestId });
  const session = await login({ email: parsed.data.email, password: parsed.data.password, requestId: req.requestId });
  setSessionCookies(res, session);
  ok(res, { accessToken: session.accessToken, user: session.user, tenant: session.tenant }, 201);
}));

router.post("/login", loginLimiter, asyncRoute(async (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) throw badRequest("Invalid login data", parsed.error.flatten());
  const session = await login({ ...parsed.data, requestId: req.requestId });
  setSessionCookies(res, session);
  ok(res, { accessToken: session.accessToken, user: session.user, tenant: session.tenant });
}));

router.post("/refresh", asyncRoute(async (req, res) => {
  const origin = req.get("origin");
  if (origin && origin !== env.WEB_ORIGIN) throw forbidden("Origin validation failed");
  const session = await rotateRefreshToken({ refreshToken: req.cookies.marginos_refresh, csrfCookie: req.cookies.marginos_csrf, csrfHeader: req.get("x-csrf-token") });
  setSessionCookies(res, session);
  ok(res, { accessToken: session.accessToken, tenant: session.tenant });
}));

router.post("/logout", asyncRoute(async (req, res) => {
  const origin = req.get("origin");
  if (origin && origin !== env.WEB_ORIGIN) throw forbidden("Origin validation failed");
  await revokeRefreshToken({ refreshToken: req.cookies.marginos_refresh, csrfCookie: req.cookies.marginos_csrf, csrfHeader: req.get("x-csrf-token"), requestId: req.requestId });
  clearSessionCookies(res);
  ok(res, { loggedOut: true });
}));

router.get("/me", authenticate, asyncRoute(async (req, res) => {
  const user = await withTenant(req.auth.tenantId, async (client) => {
    const result = await client.query("SELECT id,email,display_name FROM users WHERE id=$1", [req.auth.userId]);
    return result.rows[0];
  }, req.auth.userId);
  ok(res, { user, tenant: { id: req.auth.tenantId, role: req.auth.role } });
}));

export default router;
