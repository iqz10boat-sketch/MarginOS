import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";

test("SpendGuard imports link vendors, purchase orders, receipts and invoices before reconciliation",{
  skip:process.env.RUN_DB_INTEGRATION_TESTS!=="true"
},async t=>{
  const {createApp}=await import("../src/app.js");
  const {pool,withTenant}=await import("../src/db/pool.js");
  const server=createApp().listen(0,"127.0.0.1");
  await once(server,"listening");
  const base="http://127.0.0.1:"+server.address().port;
  t.after(async()=>{await new Promise(resolve=>server.close(resolve));await pool.end();});
  async function call(path,{method="GET",body,token,headers={}}={}){
    const requestHeaders=new Headers(headers);
    if(token)requestHeaders.set("Authorization","Bearer "+token);
    if(body!==undefined)requestHeaders.set("Content-Type","application/json");
    const response=await fetch(base+path,{method,headers:requestHeaders,body:body===undefined?undefined:JSON.stringify(body)});
    return {status:response.status,payload:await response.json().catch(()=>({}))};
  }
  const registration=await call("/api/v1/auth/register",{method:"POST",body:{
    organisationName:"SpendGuard Import Pilot",email:"spend-import-"+randomUUID()+"@example.test",
    password:"Test-password-2026-strong"
  }});
  assert.equal(registration.status,201,JSON.stringify(registration.payload));
  const owner=registration.payload.data,token=owner.accessToken,source="pilot-erp-"+randomUUID().slice(0,8);
  async function stage(sourceType,fileName,csvText){
    const response=await call("/api/v1/imports/batches",{method:"POST",token,body:{sourceType,fileName,csvText}});
    assert.equal(response.status,201,JSON.stringify(response.payload));
    assert.equal(response.payload.data.status,"ready",JSON.stringify(response.payload.data));
    return response.payload.data.id;
  }
  async function commit(batchId){
    const response=await call("/api/v1/imports/batches/"+batchId+"/commit",{method:"POST",token,body:{}});
    assert.equal(response.status,200,JSON.stringify(response.payload));
    assert.equal(response.payload.data.status,"committed");
    return response.payload.data;
  }
  async function target(batchId){
    const response=await call("/api/v1/imports/batches/"+batchId,{token});
    assert.equal(response.status,200);
    return response.payload.data.rows[0].targetRecordId;
  }

  const vendorBatch=await stage("spend_vendor","vendors.csv",
    "sourceSystem,sourceRecordId,name,taxId,defaultCurrency,email\n"+
    source+",vendor-1,North Star Facility Services,GSTIN-PILOT-001,INR,accounts@example.test\n");
  await commit(vendorBatch);
  assert.ok(await target(vendorBatch));

  const poBatch=await stage("spend_purchase_order","purchase-orders.csv",
    "sourceSystem,sourceRecordId,vendorSourceRecordId,poNumber,orderDate,currency,linesJson\n"+
    source+",po-1,vendor-1,PO-PILOT-001,2026-12-01,INR,"+
    '"[{""lineId"":""line-1"",""description"":""Asset refurbishment service"",""quantity"":""10"",""unitPrice"":""100.00""}]"\n');
  await commit(poBatch);
  assert.ok(await target(poBatch));

  const receiptBatch=await stage("spend_goods_receipt","receipts.csv",
    "sourceSystem,sourceRecordId,purchaseOrderSourceRecordId,receiptNumber,receivedAt,linesJson\n"+
    source+",grn-1,po-1,GRN-PILOT-001,2026-12-02T10:00:00Z,"+
    '"[{""sourceLineId"":""line-1"",""acceptedQuantity"":""8"",""rejectedQuantity"":""1""}]"\n');
  await commit(receiptBatch);

  const invoiceBatch=await stage("spend_invoice","invoices.csv",
    "sourceSystem,sourceRecordId,vendorSourceRecordId,purchaseOrderSourceRecordId,invoiceNumber,invoiceDate,currency,subtotal,taxTotal,additionalCharges,totalAmount,linesJson\n"+
    source+",invoice-1,vendor-1,po-1,INV-PILOT-001,2026-12-03,INR,945.00,0.00,0.00,945.00,"+
    '"[{""sourceLineId"":""line-1"",""description"":""Asset refurbishment service"",""quantity"":""9"",""unitPrice"":""105.00"",""taxAmount"":""0.00""}]"\n');
  const committed=await commit(invoiceBatch);
  assert.equal(committed.committedRowCount,1);
  const invoiceId=await target(invoiceBatch);
  const reconciled=await call("/api/v1/invoices/"+invoiceId+"/reconcile",{
    method:"POST",token,body:{},headers:{"Idempotency-Key":"pilot-import-"+randomUUID()}
  });
  assert.equal(reconciled.status,201,JSON.stringify(reconciled.payload));
  assert.equal(reconciled.payload.data.status,"needs_review");
  assert.ok(reconciled.payload.data.exceptions.some(item=>item.code==="RATE_MISMATCH"));
  assert.ok(reconciled.payload.data.exceptions.some(item=>item.code==="QUANTITY_EXCEEDS_ACCEPTED"));

  const matchedPoBatch=await stage("spend_purchase_order","matched-purchase-order.csv",
    "sourceSystem,sourceRecordId,vendorSourceRecordId,poNumber,orderDate,currency,linesJson\\n"+
    source+",po-match,vendor-1,PO-PILOT-MATCH,2026-12-01,INR,"+
    '"[{""lineId"":""line-match"",""description"":""Matched control service"",""quantity"":""5"",""unitPrice"":""100.00""}]"\\n');
  await commit(matchedPoBatch);
  const matchedReceiptBatch=await stage("spend_goods_receipt","matched-receipt.csv",
    "sourceSystem,sourceRecordId,purchaseOrderSourceRecordId,receiptNumber,receivedAt,linesJson\\n"+
    source+",grn-match,po-match,GRN-PILOT-MATCH,2026-12-02T12:00:00Z,"+
    '"[{""sourceLineId"":""line-match"",""acceptedQuantity"":""5"",""rejectedQuantity"":""0""}]"\\n');
  await commit(matchedReceiptBatch);
  const matchedInvoiceBatch=await stage("spend_invoice","matched-invoice.csv",
    "sourceSystem,sourceRecordId,vendorSourceRecordId,purchaseOrderSourceRecordId,invoiceNumber,invoiceDate,currency,subtotal,taxTotal,additionalCharges,totalAmount,linesJson\\n"+
    source+",invoice-match,vendor-1,po-match,INV-PILOT-MATCH,2026-12-03,INR,500.00,0.00,0.00,500.00,"+
    '"[{""sourceLineId"":""line-match"",""description"":""Matched control service"",""quantity"":""5"",""unitPrice"":""100.00"",""taxAmount"":""0.00""}]"\\n');
  await commit(matchedInvoiceBatch);
  const matchedInvoiceId=await target(matchedInvoiceBatch);
  const matchedResult=await call("/api/v1/invoices/"+matchedInvoiceId+"/reconcile",{
    method:"POST",token,body:{},headers:{"Idempotency-Key":"pilot-import-matched-"+randomUUID()}
  });
  assert.equal(matchedResult.status,201,JSON.stringify(matchedResult.payload));
  assert.equal(matchedResult.payload.data.status,"matched");
  const spendReport=await call("/api/v1/reports/spendguard",{token});
  assert.equal(spendReport.status,200,JSON.stringify(spendReport.payload));
  assert.equal(spendReport.payload.data.summary.invoiceCount,2);
  assert.equal(spendReport.payload.data.summary.matchedRunCount,1);
  assert.equal(spendReport.payload.data.summary.needsReviewRunCount,1);
  assert.equal(spendReport.payload.data.summary.openExceptionCount,2);
  assert.equal(spendReport.payload.data.exposureByCurrency[0].openDetectedExposure,"145.00");

  const mappings=await withTenant(owner.tenant.id,client=>client.query(
    "SELECT count(*)::int AS total FROM spend_source_records WHERE tenant_id=$1 AND source_system=$2",
    [owner.tenant.id,source]
  ),owner.user.id);
  assert.equal(mappings.rows[0].total,7);
  await assert.rejects(withTenant(owner.tenant.id,client=>client.query(
    "UPDATE spend_source_records SET source_record_id=source_record_id WHERE tenant_id=$1 AND source_system=$2",
    [owner.tenant.id,source]
  ),owner.user.id),/SpendGuard source mappings are append-only/);
  await assert.rejects(withTenant(owner.tenant.id,client=>client.query(
    "DELETE FROM spend_source_records WHERE tenant_id=$1 AND source_system=$2",
    [owner.tenant.id,source]
  ),owner.user.id),/SpendGuard source mappings are append-only/);
});
