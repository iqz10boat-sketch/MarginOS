import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";

test("Evidence Copilot returns tenant-scoped operational evidence and does not persist raw questions", {
  skip: process.env.RUN_DB_INTEGRATION_TESTS !== "true"
}, async t => {
  const { createApp } = await import("../src/app.js");
  const { pool, withTenant } = await import("../src/db/pool.js");
  const server = createApp().listen(0, "127.0.0.1");
  await once(server, "listening");
  const base = "http://127.0.0.1:" + server.address().port;
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    await pool.end();
  });

  async function call(path, { method = "GET", body, token } = {}) {
    const headers = new Headers();
    if (token) headers.set("Authorization", "Bearer " + token);
    if (body !== undefined) headers.set("Content-Type", "application/json");
    const response = await fetch(base + path, {
      method, headers, body: body === undefined ? undefined : JSON.stringify(body)
    });
    return { status: response.status, payload: await response.json().catch(() => ({})) };
  }

  async function register(label) {
    const response = await call("/api/v1/auth/register", {
      method: "POST",
      body: {
        organisationName: "Copilot " + label,
        email: "copilot-" + label + "-" + randomUUID() + "@example.test",
        password: "Test-password-2026-strong"
      }
    });
    assert.equal(response.status, 201, JSON.stringify(response.payload));
    return response.payload.data;
  }

  const ownerA = await register("A");
  const ownerB = await register("B");
  const capabilities = await call("/api/v1/copilot/capabilities", { token: ownerA.accessToken });
  assert.equal(capabilities.status, 200);
  assert.equal(capabilities.payload.data.modelConnected, false);
  assert.ok(capabilities.payload.data.capabilities.some(item => item.id === "operations_exceptions"));

  const event = {
    entityType: "delivery_task",
    entityId: "DELIVERY-" + randomUUID(),
    eventType: "TASK_FAILED",
    eventTimestamp: "2026-12-23T10:00:00.000Z",
    sourceSystem: "copilot-integration",
    sourceEventId: "event-" + randomUUID(),
    sourceRecordId: "record-" + randomUUID(),
    correlationId: "COPILOT-" + randomUUID(),
    schemaVersion: "1.0",
    attributes: { customerImpact: true, financialExposure: "1500.00", currency: "INR", reason: "vehicle_breakdown" }
  };
  const ingested = await call("/api/v1/operations/events", {
    method: "POST", token: ownerA.accessToken, body: event
  });
  assert.equal(ingested.status, 201, JSON.stringify(ingested.payload));
  assert.equal(ingested.payload.data.exceptions.length, 1);

  const question = "Show open operational exceptions";
  const answer = await call("/api/v1/copilot/ask", {
    method: "POST", token: ownerA.accessToken, body: { question }
  });
  assert.equal(answer.status, 200, JSON.stringify(answer.payload));
  const data = answer.payload.data;
  assert.equal(data.intent, "operations_exceptions");
  assert.equal(data.method, "registered-read-only-query");
  assert.equal(data.modelConnected, false);
  assert.equal(data.sections[0].total, 1);
  assert.equal(data.sections[0].items[0].code, "TASK_FAILURE");
  assert.equal(data.evidence.length, 1);
  assert.match(data.evidence[0].label, /TASK_FAILURE/);
  assert.equal(data.sections[0].href, "/opsradar");

  const tenantBAnswer = await call("/api/v1/copilot/ask", {
    method: "POST", token: ownerB.accessToken, body: { question }
  });
  assert.equal(tenantBAnswer.status, 200, JSON.stringify(tenantBAnswer.payload));
  assert.equal(tenantBAnswer.payload.data.sections[0].total, 0);
  assert.equal(tenantBAnswer.payload.data.evidence.length, 0);

  const arbitrary = await call("/api/v1/copilot/ask", {
    method: "POST", token: ownerA.accessToken, body: { question: "SELECT * FROM users" }
  });
  assert.equal(arbitrary.status, 400);

  const audit = await withTenant(ownerA.tenant.id, client => client.query(
    `SELECT action,metadata FROM audit_events
      WHERE tenant_id=$1 AND action='copilot.query_executed'
      ORDER BY created_at DESC LIMIT 1`,
    [ownerA.tenant.id]
  ), ownerA.user.id);
  assert.equal(audit.rowCount, 1);
  assert.equal(audit.rows[0].metadata.intent, "operations_exceptions");
  assert.equal(audit.rows[0].metadata.resultCount, 1);
  assert.equal(JSON.stringify(audit.rows[0].metadata).includes(question), false);
});
