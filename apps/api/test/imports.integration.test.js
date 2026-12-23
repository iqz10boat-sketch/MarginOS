import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";

test("Data Imports stages, previews and atomically commits tenant-scoped CSV batches", {
  skip: process.env.RUN_DB_INTEGRATION_TESTS !== "true"
}, async (t) => {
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

  const registration = await call("/api/v1/auth/register", { method: "POST", body: {
    organisationName: "Data Import Test", email: "imports-" + randomUUID() + "@example.test",
    password: "Test-password-2026-strong"
  }});
  assert.equal(registration.status, 201);
  const owner = registration.payload.data;
  const csv = [
    "sourceSystem,sourceRecordId,activityType,status,activityTimestamp,completedAt,city,warehouse",
    "import-test,activity-1,delivery,completed,2026-12-05T09:00:00.000Z,2026-12-05T10:00:00.000Z,Hyderabad,HYD-01",
    "import-test,activity-1,delivery,completed,2026-12-05T09:00:00.000Z,2026-12-05T10:00:00.000Z,Hyderabad,HYD-01"
  ].join("\n");
  const body = { dataset: "cost.activities", fileName: "activities.csv", csv };
  const staged = await call("/api/v1/imports/batches", { method: "POST", token: owner.accessToken, body });
  assert.equal(staged.status, 201, JSON.stringify(staged.payload));
  assert.equal(staged.payload.data.status, "validated");
  assert.equal(staged.payload.data.validRowCount, 2);
  const preview = await call("/api/v1/imports/batches/" + staged.payload.data.id, { token: owner.accessToken });
  assert.equal(preview.status, 200);
  assert.equal(preview.payload.data.rows.length, 2);

  const committed = await call("/api/v1/imports/batches/" + staged.payload.data.id + "/commit", { method: "POST", token: owner.accessToken });
  assert.equal(committed.status, 200, JSON.stringify(committed.payload));
  assert.equal(committed.payload.data.importedRowCount, 1);
  assert.equal(committed.payload.data.duplicateRowCount, 1);
  const afterCommit = await call("/api/v1/imports/batches/" + staged.payload.data.id, { token: owner.accessToken });
  assert.equal(afterCommit.payload.data.status, "committed");
  assert.deepEqual(afterCommit.payload.data.rows.map(row => row.status), ["committed", "duplicate"]);
  await assert.rejects(withTenant(owner.tenant.id, client => client.query(
    "UPDATE import_batches SET file_name='changed.csv' WHERE tenant_id=$1 AND id=$2",
    [owner.tenant.id, staged.payload.data.id]
  ), owner.user.id), /committed import batches are immutable/);

  const duplicateFile = await call("/api/v1/imports/batches", { method: "POST", token: owner.accessToken, body });
  assert.equal(duplicateFile.status, 409);
  const invalidCsv = [
    "sourceSystem,sourceRecordId,activityType,status,activityTimestamp,completedAt",
    "import-test,invalid-activity,delivery,unknown,2026-12-05T09:00:00.000Z,"
  ].join("\n");
  const rejected = await call("/api/v1/imports/batches", { method: "POST", token: owner.accessToken, body: {
    dataset: "cost.activities", fileName: "invalid.csv", csv: invalidCsv
  }});
  assert.equal(rejected.status, 201);
  assert.equal(rejected.payload.data.status, "rejected");
  assert.equal(rejected.payload.data.invalidRowCount, 1);
  const refused = await call("/api/v1/imports/batches/" + rejected.payload.data.id + "/commit", { method: "POST", token: owner.accessToken });
  assert.equal(refused.status, 409);

  const other = await call("/api/v1/auth/register", { method: "POST", body: {
    organisationName: "Other Import Workspace", email: "imports-other-" + randomUUID() + "@example.test",
    password: "Test-password-2026-strong"
  }});
  assert.equal(other.status, 201);
  const hidden = await call("/api/v1/imports/batches/" + staged.payload.data.id, { token: other.payload.data.accessToken });
  assert.equal(hidden.status, 404);
  const isolated = await call("/api/v1/imports/batches", { token: other.payload.data.accessToken });
  assert.equal(isolated.status, 200);
  assert.equal(isolated.payload.data.total, 0);
});
