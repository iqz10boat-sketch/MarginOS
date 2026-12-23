import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";

test("Audit Log exposes filtered, tenant-isolated read-only events", {
  skip: process.env.RUN_DB_INTEGRATION_TESTS !== "true"
}, async (t) => {
  const { createApp } = await import("../src/app.js");
  const { pool, withTenant } = await import("../src/db/pool.js");
  const { writeAudit } = await import("../src/lib/audit.js");
  const server = createApp().listen(0, "127.0.0.1");
  await once(server, "listening");
  const base = "http://127.0.0.1:" + server.address().port;
  t.after(async () => { await new Promise(resolve => server.close(resolve)); await pool.end(); });

  async function call(path, { method = "GET", body, token } = {}) {
    const headers = new Headers();
    if (token) headers.set("Authorization", "Bearer " + token);
    if (body !== undefined) headers.set("Content-Type", "application/json");
    const response = await fetch(base + path, {
      method, headers, body: body === undefined ? undefined : JSON.stringify(body)
    });
    return { status: response.status, payload: await response.json().catch(() => ({})) };
  }

  const first = await call("/api/v1/auth/register", { method: "POST", body: {
    organisationName: "Audit Test", email: "audit-" + randomUUID() + "@example.test",
    password: "Test-password-2026-strong"
  }});
  assert.equal(first.status, 201);
  const owner = first.payload.data;
  await withTenant(owner.tenant.id, async client => {
    await writeAudit(client, {
      tenantId: owner.tenant.id, actorId: owner.user.id, requestId: "request-audit-1",
      action: "invoice.created", resourceType: "invoice", metadata: { total: "125.00", currency: "INR" }
    });
    await writeAudit(client, {
      tenantId: owner.tenant.id, actorId: owner.user.id, requestId: "request-audit-2",
      action: "vendor.updated", resourceType: "vendor", metadata: { status: "inactive" }
    });
  }, owner.user.id);

  const filtered = await call("/api/v1/audit/events?action=invoice.created&resourceType=invoice", { token: owner.accessToken });
  assert.equal(filtered.status, 200, JSON.stringify(filtered.payload));
  assert.equal(filtered.payload.data.total, 1);
  assert.equal(filtered.payload.data.items[0].action, "invoice.created");
  assert.equal(filtered.payload.data.items[0].actor_email, owner.user.email);
  assert.equal(filtered.payload.data.items[0].metadata.currency, "INR");

  const invalidRange = await call(
    "/api/v1/audit/events?from=2026-12-31T00%3A00%3A00.000Z&to=2026-12-01T00%3A00%3A00.000Z",
    { token: owner.accessToken }
  );
  assert.equal(invalidRange.status, 400);

  const second = await call("/api/v1/auth/register", { method: "POST", body: {
    organisationName: "Other Audit Tenant", email: "audit-other-" + randomUUID() + "@example.test",
    password: "Test-password-2026-strong"
  }});
  assert.equal(second.status, 201);
  const isolated = await call("/api/v1/audit/events?action=invoice.created", { token: second.payload.data.accessToken });
  assert.equal(isolated.status, 200);
  assert.equal(isolated.payload.data.total, 0);
});
