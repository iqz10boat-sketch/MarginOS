import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";

test("Data Imports stages previews and atomically commits domain records with tenant isolation", {
  skip: process.env.RUN_DB_INTEGRATION_TESTS !== "true"
}, async t => {
  const { createApp } = await import("../src/app.js");
  const { pool, withTenant } = await import("../src/db/pool.js");
  const server = createApp().listen(0, "127.0.0.1");
  await once(server, "listening");
  const base = "http://127.0.0.1:" + server.address().port;
  t.after(async () => { await new Promise(resolve => server.close(resolve)); await pool.end(); });
  async function call(path, { method = "GET", body, token } = {}) {
    const headers = new Headers();
    if (token) headers.set("Authorization", "Bearer " + token);
    if (body !== undefined) headers.set("Content-Type", "application/json");
    const response = await fetch(base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: response.status, payload: await response.json().catch(() => ({})) };
  }
  async function register(label) {
    const response = await call("/api/v1/auth/register", {
      method: "POST",
      body: { organisationName: "Data Imports " + label, email: "imports-" + label + "-" + randomUUID() + "@example.test", password: "Test-password-2026-strong" }
    });
    assert.equal(response.status, 201, JSON.stringify(response.payload));
    return response.payload.data;
  }
  const owner = await register("owner");
  const other = await register("other");
  const capabilities = await call("/api/v1/imports/capabilities", { token: owner.accessToken });
  assert.equal(capabilities.status, 200);
  assert.equal(capabilities.payload.data.templates.length, 4);
  assert.ok(capabilities.payload.data.templates.every(item => item.canRead && item.canImport));

  const badCsv =
    "sourceSystem,sourceRecordId,activityType,status,activityTimestamp,completedAt,vendorId\n" +
    "atomic-import,first,delivery,completed,2026-12-23T09:00:00Z,2026-12-23T10:00:00Z,\n" +
    "atomic-import,second,delivery,completed,2026-12-23T09:00:00Z,2026-12-23T10:00:00Z," + randomUUID() + "\n";
  const failedStage = await call("/api/v1/imports/batches", {
    method: "POST", token: owner.accessToken, body: { sourceType: "cost_activity", fileName: "atomic.csv", csvText: badCsv }
  });
  assert.equal(failedStage.status, 201, JSON.stringify(failedStage.payload));
  assert.equal(failedStage.payload.data.status, "ready");
  const failedCommit = await call("/api/v1/imports/batches/" + failedStage.payload.data.id + "/commit", {
    method: "POST", token: owner.accessToken, body: {}
  });
  assert.equal(failedCommit.status, 404, JSON.stringify(failedCommit.payload));
  const noPartialRows = await withTenant(owner.tenant.id, client => client.query(
    "SELECT count(*)::int AS total FROM cost_activities WHERE tenant_id=$1 AND source_system='atomic-import'",
    [owner.tenant.id]
  ), owner.user.id);
  assert.equal(noPartialRows.rows[0].total, 0);
  const failedDetail = await call("/api/v1/imports/batches/" + failedStage.payload.data.id, { token: owner.accessToken });
  assert.equal(failedDetail.payload.data.status, "ready");
  assert.ok(failedDetail.payload.data.rows.every(row => row.status === "valid"));

  const csv =
    "sourceSystem,sourceRecordId,activityType,status,activityTimestamp,completedAt,city,warehouse\n" +
    "csv-source,delivery-001,delivery,completed,2026-12-23T09:00:00Z,2026-12-23T10:00:00Z,Hyderabad,Central\n" +
    "csv-source,repair-001,repair,completed,2026-12-23T11:00:00Z,2026-12-23T12:00:00Z,Hyderabad,Central\n";
  const staged = await call("/api/v1/imports/batches", {
    method: "POST", token: owner.accessToken, body: { sourceType: "cost_activity", fileName: "activities.csv", csvText: csv }
  });
  assert.equal(staged.status, 201, JSON.stringify(staged.payload));
  const batchId = staged.payload.data.id;
  assert.equal(staged.payload.data.status, "ready");
  assert.equal(staged.payload.data.validRowCount, 2);
  assert.equal(staged.payload.data.invalidRowCount, 0);
  assert.equal(staged.payload.data.rows.length, 2);
  const duplicateUpload = await call("/api/v1/imports/batches", {
    method: "POST", token: owner.accessToken, body: { sourceType: "cost_activity", fileName: "same-data.csv", csvText: csv }
  });
  assert.equal(duplicateUpload.status, 200);
  assert.equal(duplicateUpload.payload.data.id, batchId);
  assert.equal(duplicateUpload.payload.data.duplicateUpload, true);
  const hidden = await call("/api/v1/imports/batches/" + batchId, { token: other.accessToken });
  assert.equal(hidden.status, 404);

  const committed = await call("/api/v1/imports/batches/" + batchId + "/commit", {
    method: "POST", token: owner.accessToken, body: {}
  });
  assert.equal(committed.status, 200, JSON.stringify(committed.payload));
  assert.equal(committed.payload.data.status, "committed");
  assert.equal(committed.payload.data.committedRowCount, 2);
  assert.equal(committed.payload.data.duplicateRowCount, 0);
  const replay = await call("/api/v1/imports/batches/" + batchId + "/commit", {
    method: "POST", token: owner.accessToken, body: {}
  });
  assert.equal(replay.status, 200);
  assert.equal(replay.payload.data.alreadyCommitted, true);
  const activities = await withTenant(owner.tenant.id, client => client.query(
    "SELECT id FROM cost_activities WHERE tenant_id=$1 AND source_system='csv-source' ORDER BY source_record_id",
    [owner.tenant.id]
  ), owner.user.id);
  assert.equal(activities.rowCount, 2);
  const finalDetail = await call("/api/v1/imports/batches/" + batchId, { token: owner.accessToken });
  assert.ok(finalDetail.payload.data.rows.every(row => row.status === "committed" && row.targetRecordId));
  await assert.rejects(withTenant(owner.tenant.id, client => client.query(
    "UPDATE import_batches SET file_name=file_name WHERE tenant_id=$1 AND id=$2", [owner.tenant.id, batchId]
  ), owner.user.id), /committed import batches are immutable/);
  await assert.rejects(withTenant(owner.tenant.id, client => client.query(
    "DELETE FROM import_batch_rows WHERE tenant_id=$1 AND batch_id=$2", [owner.tenant.id, batchId]
  ), owner.user.id), /cannot be deleted/);
  const audit = await withTenant(owner.tenant.id, client => client.query(
    "SELECT action,metadata FROM audit_events WHERE tenant_id=$1 AND resource_id=$2 ORDER BY created_at",
    [owner.tenant.id, batchId]
  ), owner.user.id);
  assert.ok(audit.rows.some(row => row.action === "import.batch_staged"));
  assert.ok(audit.rows.some(row => row.action === "import.batch_committed"));
});
