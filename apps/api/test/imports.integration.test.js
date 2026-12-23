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

  await assert.rejects(withTenant(owner.tenant.id, client => client.query(
    `INSERT INTO import_batch_rows(tenant_id,batch_id,row_number,raw_row,status)
     VALUES($1,$2,99,'{"sourceRecordId":"late-row"}'::jsonb,'valid')`,
    [owner.tenant.id,staged.payload.data.id]
  ), owner.user.id), /rows in committed import batches are immutable/);
  const secondStage=await call("/api/v1/imports/batches",{method:"POST",token:owner.accessToken,body:{
    dataset:"cost.activities",fileName:"second-activities.csv",csv:[
      "sourceSystem,sourceRecordId,activityType,status,activityTimestamp,completedAt",
      "import-test,activity-2,delivery,completed,2026-12-06T09:00:00.000Z,2026-12-06T10:00:00.000Z"
    ].join("\\n")
  }});
  assert.equal(secondStage.status,201,JSON.stringify(secondStage.payload));
  await assert.rejects(withTenant(owner.tenant.id, client => client.query(
    "UPDATE import_batch_rows SET batch_id=$3 WHERE tenant_id=$1 AND id=$2",
    [owner.tenant.id,afterCommit.payload.data.rows[0].id,secondStage.payload.data.id]
  ), owner.user.id), /staged import row identity is immutable/);

  const activityId = afterCommit.payload.data.rows[0].result_resource_id;
  const channel = await call("/api/v1/growth/channels", { method: "POST", token: owner.accessToken, body: {
    channelCode: "import-paid-search", name: "Import Paid Search"
  }});
  assert.equal(channel.status, 201);
  const campaign = await call("/api/v1/growth/campaigns", { method: "POST", token: owner.accessToken, body: {
    channelId: channel.payload.data.id, campaignCode: "import-campaign", name: "Import Campaign"
  }});
  assert.equal(campaign.status, 201);
  const spendCsv = [
    "campaignId,sourceSystem,sourceRecordId,occurredOn,amount,currency",
    channel.status===201 ? campaign.payload.data.id+",ads,spend-import-1,2026-12-05,125.00,INR" : ""
  ].join("\n");
  const spendBatch = await call("/api/v1/imports/batches", { method: "POST", token: owner.accessToken, body: {
    dataset: "growth.spend", fileName: "growth-spend.csv", csv: spendCsv
  }});
  assert.equal(spendBatch.status, 201, JSON.stringify(spendBatch.payload));
  const spendCommitted = await call("/api/v1/imports/batches/" + spendBatch.payload.data.id + "/commit", { method: "POST", token: owner.accessToken });
  assert.equal(spendCommitted.status, 200);
  assert.equal(spendCommitted.payload.data.importedRowCount, 1);
  const growthSpend = await call("/api/v1/growth/spend", { token: owner.accessToken });
  assert.equal(growthSpend.status, 200);assert.equal(growthSpend.payload.data.total, 1);

  const costRecordCsv = [
    "sourceSystem,sourceRecordId,occurredOn,category,description,amount,currency,costScope,activityType,activityId",
    "import-test,direct-cost-1,2026-12-05,delivery_partner,Direct delivery cost,50.00,INR,direct,delivery," + activityId
  ].join("\n");
  const costBatch = await call("/api/v1/imports/batches", { method: "POST", token: owner.accessToken, body: {
    dataset: "cost.records", fileName: "cost-records.csv", csv: costRecordCsv
  }});
  assert.equal(costBatch.status, 201, JSON.stringify(costBatch.payload));
  const costCommitted = await call("/api/v1/imports/batches/" + costBatch.payload.data.id + "/commit", { method: "POST", token: owner.accessToken });
  assert.equal(costCommitted.status, 200, JSON.stringify(costCommitted.payload));
  const costRows = await call("/api/v1/costs/records", { token: owner.accessToken });
  assert.equal(costRows.status, 200);assert.equal(costRows.payload.data.total, 1);

  const eventCsv = [
    "entityType,entityId,eventType,eventTimestamp,sourceSystem,sourceEventId,sourceRecordId,correlationId,schemaVersion,attributes",
    'delivery_task,task-import-1,TASK_FAILED,2026-12-05T09:00:00.000Z,wms,event-import-1,record-import-1,correlation-import-1,1.0,"{""reason"":""late_dispatch""}"'
  ].join("\n");
  const eventBatch = await call("/api/v1/imports/batches", { method: "POST", token: owner.accessToken, body: {
    dataset: "ops.events", fileName: "ops-events.csv", csv: eventCsv
  }});
  assert.equal(eventBatch.status, 201, JSON.stringify(eventBatch.payload));
  const eventCommitted = await call("/api/v1/imports/batches/" + eventBatch.payload.data.id + "/commit", { method: "POST", token: owner.accessToken });
  assert.equal(eventCommitted.status, 200, JSON.stringify(eventCommitted.payload));
  const opsEvents = await call("/api/v1/operations/events?entityType=delivery_task&eventType=TASK_FAILED", { token: owner.accessToken });
  assert.equal(opsEvents.status, 200);assert.equal(opsEvents.payload.data.total, 1);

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
