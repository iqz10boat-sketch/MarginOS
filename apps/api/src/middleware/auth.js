import jwt from "jsonwebtoken";
import { env } from "../config/env.js";
import { pool, withTenant } from "../db/pool.js";
import { unauthorized } from "../lib/errors.js";

export async function authenticate(req, _res, next) {
  try {
    const header = req.get("authorization") ?? "";
    const token = header.startsWith("Bearer ") ? header.slice(7) : "";
    if (!token) throw unauthorized();
    const claims = jwt.verify(token, env.JWT_ACCESS_SECRET, { algorithms: ["HS256"], issuer: "marginos-api", audience: "marginos-web" });
    if (!claims.sub || !claims.tid || !claims.sid) throw unauthorized();
    const sessionResult = await pool.query(
      "SELECT s.id FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.id=$1 AND s.user_id=$2 AND s.tenant_id=$3 AND s.revoked_at IS NULL AND s.expires_at>now() AND u.status='active'",
      [claims.sid, claims.sub, claims.tid]
    );
    if (sessionResult.rowCount !== 1) throw unauthorized("Session expired or revoked");
    const membership = await withTenant(claims.tid, (client) => client.query(
      "SELECT role FROM memberships WHERE tenant_id=$1 AND user_id=$2 AND status='active'",
      [claims.tid, claims.sub]
    ), claims.sub);
    if (membership.rowCount !== 1) throw unauthorized("Organisation membership is not active");
    req.auth = { userId: claims.sub, tenantId: claims.tid, sessionId: claims.sid, role: membership.rows[0].role };
    next();
  } catch (error) {
    if (["JsonWebTokenError", "TokenExpiredError", "NotBeforeError"].includes(error.name)) return next(unauthorized("Invalid or expired access token"));
    next(error);
  }
}
