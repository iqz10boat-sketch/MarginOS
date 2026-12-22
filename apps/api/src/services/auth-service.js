import { randomBytes, randomUUID, createHash, timingSafeEqual } from "node:crypto";
import argon2 from "argon2";
import jwt from "jsonwebtoken";
import { pool, withTenant, withSystemTransaction } from "../db/pool.js";
import { env } from "../config/env.js";
import { conflict, unauthorized, forbidden } from "../lib/errors.js";
import { writeAudit } from "../lib/audit.js";

const sha256 = (value) => createHash("sha256").update(value).digest("hex");
const safeEqual = (left, right) => {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length === b.length && timingSafeEqual(a, b);
};
const newOpaqueToken = () => randomBytes(48).toString("base64url");

function issueAccessToken({ userId, tenantId, sessionId, role }) {
  return jwt.sign({ tid: tenantId, sid: sessionId }, env.JWT_ACCESS_SECRET, {
    algorithm: "HS256", subject: userId, expiresIn: env.ACCESS_TOKEN_TTL,
    issuer: "marginos-api", audience: "marginos-web"
  });
}

export async function registerTenant({ name, email, password, requestId }) {
  const passwordHash = await argon2.hash(password, { type: argon2.argon2id, memoryCost: 65_536, timeCost: 3, parallelism: 1 });
  return withSystemTransaction(async (client) => {
    const existing = await client.query("SELECT id FROM users WHERE lower(email)=lower($1)", [email]);
    if (existing.rowCount) throw conflict("An account with this email already exists");
    const tenantId = randomUUID();
    const userId = randomUUID();
    await client.query("INSERT INTO tenants (id,name) VALUES ($1,$2)", [tenantId, name]);
    await client.query("SELECT set_config('app.tenant_id',$1,true),set_config('app.user_id',$2,true)", [tenantId, userId]);
    await client.query("INSERT INTO users (id,email,password_hash,display_name) VALUES ($1,lower($2),$3,$4)", [userId, email, passwordHash, name]);
    await client.query("INSERT INTO memberships (tenant_id,user_id,role,status) VALUES ($1,$2,'tenant_owner','active')", [tenantId, userId]);
    await writeAudit(client, { tenantId, actorId: userId, action: "tenant.created", resourceType: "tenant", resourceId: tenantId, requestId });
    return { tenantId, userId };
  });
}

async function firstActiveMembership(userId) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT set_config('app.user_id',$1,true)", [userId]);
    const result = await client.query(
      "SELECT tenant_id,role FROM memberships WHERE user_id=$1 AND status='active' ORDER BY created_at ASC LIMIT 1",
      [userId]
    );
    await client.query("COMMIT");
    return result.rows[0] ?? null;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally { client.release(); }
}

export async function login({ email, password, requestId }) {
  const userResult = await pool.query(
    "SELECT id,email,password_hash,display_name,status FROM users WHERE lower(email)=lower($1)", [email]
  );
  const user = userResult.rows[0];
  const valid = user && user.status === "active" && await argon2.verify(user.password_hash, password).catch(() => false);
  if (!valid) throw unauthorized("Invalid email or password");
  const membership = await firstActiveMembership(user.id);
  if (!membership) throw unauthorized("No active organisation membership");

  const refreshToken = newOpaqueToken();
  const csrfToken = newOpaqueToken();
  const sessionId = randomUUID();
  const familyId = randomUUID();
  await pool.query(
    "INSERT INTO sessions (id,tenant_id,user_id,family_id,refresh_token_hash,csrf_token_hash,expires_at) VALUES ($1,$2,$3,$4,$5,$6,now()+($7::int*interval '1 day'))",
    [sessionId, membership.tenant_id, user.id, familyId, sha256(refreshToken), sha256(csrfToken), env.REFRESH_TOKEN_TTL_DAYS]
  );
  await withTenant(membership.tenant_id, (client) => writeAudit(client, {
    tenantId: membership.tenant_id, actorId: user.id, action: "auth.login", resourceType: "session", resourceId: sessionId, requestId
  }), user.id);

  return {
    accessToken: issueAccessToken({ userId: user.id, tenantId: membership.tenant_id, sessionId, role: membership.role }),
    refreshToken, csrfToken,
    user: { id: user.id, email: user.email, displayName: user.display_name },
    tenant: { id: membership.tenant_id, role: membership.role }
  };
}

export async function rotateRefreshToken({ refreshToken, csrfCookie, csrfHeader }) {
  if (!refreshToken) throw unauthorized("Refresh session missing");
  if (!csrfCookie || !csrfHeader || !safeEqual(csrfCookie, csrfHeader)) throw forbidden("CSRF validation failed");
  const client = await pool.connect();
  let rotated;
  try {
    await client.query("BEGIN");
    const found = await client.query("SELECT * FROM sessions WHERE refresh_token_hash=$1 FOR UPDATE", [sha256(refreshToken)]);
    const current = found.rows[0];
    if (!current) throw unauthorized("Refresh session is invalid");
    if (!safeEqual(current.csrf_token_hash, sha256(csrfCookie))) throw forbidden("CSRF validation failed");
    if (current.revoked_at) {
      await client.query("UPDATE sessions SET revoked_at=COALESCE(revoked_at,now()) WHERE family_id=$1", [current.family_id]);
      await client.query("COMMIT");
      throw unauthorized("Refresh token reuse detected; session family revoked");
    }
    if (new Date(current.expires_at).getTime() <= Date.now()) throw unauthorized("Refresh session expired");
    const nextRefreshToken = newOpaqueToken();
    const nextCsrfToken = newOpaqueToken();
    const nextSessionId = randomUUID();
    await client.query(
      "INSERT INTO sessions (id,tenant_id,user_id,family_id,refresh_token_hash,csrf_token_hash,expires_at) VALUES ($1,$2,$3,$4,$5,$6,now()+($7::int*interval '1 day'))",
      [nextSessionId, current.tenant_id, current.user_id, current.family_id, sha256(nextRefreshToken), sha256(nextCsrfToken), env.REFRESH_TOKEN_TTL_DAYS]
    );
    await client.query("UPDATE sessions SET revoked_at=now(),replaced_by=$2 WHERE id=$1", [current.id, nextSessionId]);
    await client.query("COMMIT");
    rotated = { current, nextRefreshToken, nextCsrfToken, nextSessionId };
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally { client.release(); }

  const roleResult = await withTenant(rotated.current.tenant_id, (tx) => tx.query(
    "SELECT role FROM memberships WHERE tenant_id=$1 AND user_id=$2 AND status='active'",
    [rotated.current.tenant_id, rotated.current.user_id]
  ), rotated.current.user_id);
  if (!roleResult.rowCount) throw unauthorized("Organisation membership is not active");
  return {
    accessToken: issueAccessToken({ userId: rotated.current.user_id, tenantId: rotated.current.tenant_id, sessionId: rotated.nextSessionId, role: roleResult.rows[0].role }),
    refreshToken: rotated.nextRefreshToken,
    csrfToken: rotated.nextCsrfToken,
    tenant: { id: rotated.current.tenant_id, role: roleResult.rows[0].role }
  };
}

export async function revokeRefreshToken({ refreshToken, csrfCookie, csrfHeader, requestId }) {
  if (!refreshToken) return;
  if (!csrfCookie || !csrfHeader || !safeEqual(csrfCookie, csrfHeader)) throw forbidden("CSRF validation failed");
  const client = await pool.connect();
  let current;
  try {
    await client.query("BEGIN");
    const found = await client.query("SELECT * FROM sessions WHERE refresh_token_hash=$1 FOR UPDATE", [sha256(refreshToken)]);
    current = found.rows[0];
    if (current && safeEqual(current.csrf_token_hash, sha256(csrfCookie)) && !current.revoked_at) {
      await client.query("UPDATE sessions SET revoked_at=now() WHERE id=$1", [current.id]);
    }
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally { client.release(); }
  if (current) await withTenant(current.tenant_id, (tx) => writeAudit(tx, {
    tenantId: current.tenant_id, actorId: current.user_id, action: "auth.logout", resourceType: "session", resourceId: current.id, requestId
  }), current.user_id);
}
