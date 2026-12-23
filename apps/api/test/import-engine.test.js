import test from "node:test";
import assert from "node:assert/strict";
import { parseCsv, validateImportCsv, IMPORT_TEMPLATES } from "../src/services/import-engine.js";
import { hasPermission } from "../src/middleware/permissions.js";

test("CSV parser handles BOM, CRLF, quoted commas, escaped quotes and multiline fields", () => {
  const csv = "\uFEFFsourceSystem,sourceRecordId,category,description,amount\r\n" +
    'erp,rec-1,fuel,"Diesel, premium",10.00\r\n' +
    'erp,rec-2,repair,"Technician said ""replace the hose""\nconfirmed",20.00\r\n';
  const parsed = parseCsv(csv);
  assert.equal(parsed.headers[0], "sourceSystem");
  assert.equal(parsed.data.length, 2);
  assert.equal(parsed.data[0].values[3], "Diesel, premium");
  assert.equal(parsed.data[1].values[3], 'Technician said "replace the hose"\nconfirmed');
});

test("CSV parser rejects malformed quoting, duplicate headers, header-only files and oversized fields", () => {
  assert.throws(() => parseCsv('a,b\n"unterminated,x\n'), /unclosed quoted field/);
  assert.throws(() => parseCsv("a,A\n1,2\n"), /duplicate column headers/);
  assert.throws(() => parseCsv("a,b\n"), /at least one data row/);
  assert.throws(() => parseCsv("a\n" + "x".repeat(4001) + "\n"), /4,000 character limit/);
});

test("Row width and Cost activity completion invariants are validated before commit", () => {
  const width = validateImportCsv("cost_activity",
    "sourceSystem,sourceRecordId,activityType,status,activityTimestamp\n" +
    "erp,one,delivery,completed,2026-12-23T10:00:00Z,unexpected\n");
  assert.equal(width.status, "needs_review");
  assert.equal(width.rows[0].errors[0].code, "column_count");
  const parsed = validateImportCsv("cost_activity",
    "sourceSystem,sourceRecordId,activityType,status,activityTimestamp\n" +
    "erp,one,delivery,completed,2026-12-23T10:00:00Z\n" +
    "erp,two,delivery,in_progress,2026-12-23T10:00:00Z\n");
  assert.equal(parsed.rowCount, 2);
  assert.equal(parsed.validRowCount, 1);
  assert.equal(parsed.invalidRowCount, 1);
  assert.equal(parsed.rows[0].errors[0].field, "completedAt");
  assert.equal(parsed.rows[1].status, "valid");
});

test("Duplicate source identifiers inside a file are marked invalid", () => {
  const parsed = validateImportCsv("growth_spend",
    "campaignId,sourceSystem,sourceRecordId,occurredOn,amount,currency\n" +
    "00000000-0000-4000-8000-000000000001,erp,spend-1,2026-12-23,100.00,INR\n" +
    "00000000-0000-4000-8000-000000000001,erp,spend-1,2026-12-23,100.00,INR\n");
  assert.equal(parsed.validRowCount, 1);
  assert.equal(parsed.invalidRowCount, 1);
  assert.equal(parsed.rows[1].errors[0].code, "duplicate_in_file");
});

test("OpsRadar import parses JSON attributes and validates numeric evidence strings", () => {
  const valid = validateImportCsv("ops_event",
    "entityType,entityId,eventType,eventTimestamp,sourceSystem,sourceEventId,sourceRecordId,attributesJson\n" +
    'delivery_task,d-1,TASK_FAILED,2026-12-23T10:00:00Z,erp,event-1,record-1,"{""financialExposure"":""100.00"",""currency"":""INR""}"\n');
  assert.equal(valid.validRowCount, 1);
  assert.equal(valid.rows[0].normalized.attributes.financialExposure, "100.00");
  const invalid = validateImportCsv("ops_event",
    "entityType,entityId,eventType,eventTimestamp,sourceSystem,sourceEventId,sourceRecordId,attributesJson\n" +
    'delivery_task,d-1,TASK_FAILED,2026-12-23T10:00:00Z,erp,event-1,record-1,"{""financialExposure"":100}"\n');
  assert.equal(invalid.invalidRowCount, 1);
});

test("Import source permissions match existing domain write access", () => {
  assert.equal(hasPermission("operations_manager", "ops.write"), true);
  assert.equal(hasPermission("operations_manager", "cost.write"), true);
  assert.equal(hasPermission("operations_manager", "growth.write"), false);
  assert.equal(hasPermission("finance_admin", "growth.write"), true);
  assert.equal(hasPermission("viewer", "cost.write"), false);
  assert.equal(Object.keys(IMPORT_TEMPLATES).length, 8);
});

test("SpendGuard CSV templates validate linked source-line references and invoice arithmetic",()=>{
  const po=validateImportCsv("spend_purchase_order",
    "sourceSystem,sourceRecordId,vendorSourceRecordId,poNumber,orderDate,currency,linesJson\n"+
    'erp,po-1,vendor-1,PO-100,2026-12-01,INR,"[{""lineId"":""line-1"",""description"":""Cleaning service"",""quantity"":""10"",""unitPrice"":""100.00""}]"\n');
  assert.equal(po.validRowCount,1);
  assert.equal(po.rows[0].normalized.lines[0].lineId,"line-1");
  const invalid=validateImportCsv("spend_invoice",
    "sourceSystem,sourceRecordId,vendorSourceRecordId,purchaseOrderSourceRecordId,invoiceNumber,invoiceDate,currency,subtotal,taxTotal,additionalCharges,totalAmount,linesJson\n"+
    'erp,inv-1,vendor-1,po-1,INV-100,2026-12-02,INR,999.00,0.00,0.00,999.00,"[{""sourceLineId"":""line-1"",""description"":""Cleaning service"",""quantity"":""10"",""unitPrice"":""100.00"",""taxAmount"":""0.00""}]"\n');
  assert.equal(invalid.invalidRowCount,1);
  assert.ok(invalid.rows[0].errors.some(error=>error.field==="subtotal"));
});
test("SpendGuard import sources inherit spend permissions",()=>{
  assert.equal(hasPermission("finance_admin","spend.write"),true);
  assert.equal(hasPermission("finance_reviewer","spend.write"),false);
  assert.equal(hasPermission("tenant_owner","spend.write"),true);
  assert.equal(hasPermission("viewer","spend.write"),false);
});

test("SpendGuard downloadable example CSV files are valid and ready to stage",()=>{
  for(const sourceType of ["spend_vendor","spend_purchase_order","spend_goods_receipt","spend_invoice"]){
    const template=IMPORT_TEMPLATES[sourceType];
    assert.ok(template.exampleCsv,sourceType+" must provide an example CSV");
    const parsed=validateImportCsv(sourceType,template.exampleCsv);
    assert.equal(parsed.status,"ready",JSON.stringify(parsed.rows));
    assert.equal(parsed.validRowCount,1);
  }
});
