import test from "node:test";
import assert from "node:assert/strict";
import { parseAndValidateImport, sha256 } from "../src/services/import-engine.js";

test("CSV import parser handles quoted commas, CRLF and optional columns", () => {
  const csv = [
    "sourceSystem,sourceRecordId,activityType,status,activityTimestamp,completedAt,city,warehouse",
    'ops,"activity-1",delivery,completed,2026-12-05T09:00:00.000Z,2026-12-05T10:00:00.000Z,"Hyderabad, Telangana",HYD-01'
  ].join("\r\n");
  const result = parseAndValidateImport("cost.activities", csv);
  assert.equal(result.rowCount, 1);
  assert.equal(result.validRowCount, 1);
  assert.equal(result.rows[0].normalizedRow.city, "Hyderabad, Telangana");
  assert.equal(result.rows[0].normalizedRow.productCategory, null);
  assert.equal(sha256(csv).length, 64);
});

test("CSV import parser reports row-level schema errors and rejects unknown headers", () => {
  const csv = [
    "sourceSystem,sourceRecordId,activityType,status,activityTimestamp,completedAt",
    "ops,activity-2,delivery,unknown,2026-12-05T09:00:00.000Z,"
  ].join("\n");
  const result = parseAndValidateImport("cost.activities", csv);
  assert.equal(result.invalidRowCount, 1);
  assert.equal(result.rows[0].status, "invalid");
  assert.ok(result.rows[0].validationErrors.length > 0);
  assert.throws(
    () => parseAndValidateImport("cost.activities", "sourceSystem,sourceRecordId,secret\nops,id,token"),
    /CSV columns do not match/
  );
});

test("CSV import parser validates JSON attributes for OpsRadar events", () => {
  const good = [
    "entityType,entityId,eventType,eventTimestamp,sourceSystem,sourceEventId,sourceRecordId,attributes",
    'delivery_task,task-1,TASK_FAILED,2026-12-05T09:00:00.000Z,wms,event-1,record-1,"{""reason"":""driver_delay""}"'
  ].join("\n");
  const result = parseAndValidateImport("ops.events", good);
  assert.equal(result.validRowCount, 1);
  assert.equal(result.rows[0].normalizedRow.attributes.reason, "driver_delay");
  const bad = good.replace('"{""reason"":""driver_delay""}"', '"{bad json}"');
  assert.equal(parseAndValidateImport("ops.events", bad).invalidRowCount, 1);
});
