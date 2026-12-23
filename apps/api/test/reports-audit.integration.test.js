import test from "node:test";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {once} from "node:events";

test("SpendGuard report and audit browser are tenant-scoped and permission-gated",{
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
  async function register(label){
    const result=await call("/api/v1/auth/register",{method:"POST",body:{
      organisationName:"Reporting "+label,email:"reporting-"+label+"-"+randomUUID()+"@example.test",
      password:"Test-password-2026-strong"
    }});
    assert.equal(result.status,201,JSON.stringify(result.payload));return result.payload.data;
  }
  const owner=await register("owner"),reader=await register("reader");
  const vendor=await call("/api/v1/vendors",{method:"POST",token:owner.accessToken,body:{
    name:"Report Supplier "+randomUUID(),defaultCurrency:"INR"
  }});
  assert.equal(vendor.status,201,JSON.stringify(vendor.payload));
  const po=await call("/api/v1/purchase-orders",{method:"POST",token:owner.accessToken,body:{
    vendorId:vendor.payload.data.id,poNumber:"RPT-PO-"+randomUUID().slice(0,8),
    orderDate:"2026-12-01",currency:"INR",lines:[{description:"Refurbishment",quantity:"10",unitPrice:"100.00"}]
  }});
  assert.equal(po.status,201,JSON.stringify(po.payload));
  const line=po.payload.data.lines[0];
  const grn=await call("/api/v1/goods-received",{method:"POST",token:owner.accessToken,body:{
    purchaseOrderId:po.payload.data.id,receiptNumber:"RPT-GRN-"+randomUUID().slice(0,8),
    lines:[{purchaseOrderLineId:line.id,acceptedQuantity:"8",rejectedQuantity:"1"}]
  }});
  assert.equal(grn.status,201,JSON.stringify(grn.payload));
  const invoice=await call("/api/v1/invoices",{method:"POST",token:owner.accessToken,body:{
    vendorId:vendor.payload.data.id,purchaseOrderId:po.payload.data.id,invoiceNumber:"RPT-INV-"+randomUUID().slice(0,8),
    invoiceDate:"2026-12-02",currency:"INR",subtotal:"945.00",taxTotal:"0.00",additionalCharges:"0.00",totalAmount:"945.00",
    lines:[{purchaseOrderLineId:line.id,description:"Refurbishment",quantity:"9",unitPrice:"105.00",taxAmount:"0.00"}]
  }});
  assert.equal(invoice.status,201,JSON.stringify(invoice.payload));
  const reconciliation=await call("/api/v1/invoices/"+invoice.payload.data.id+"/reconcile",{
    method:"POST",token:owner.accessToken,body:{},headers:{"Idempotency-Key":"report-"+randomUUID()}
  });
  assert.equal(reconciliation.status,201,JSON.stringify(reconciliation.payload));
  const report=await call("/api/v1/reports/spendguard",{token:owner.accessToken});
  assert.equal(report.status,200,JSON.stringify(report.payload));
  assert.equal(report.payload.data.summary.invoiceCount,1);
  assert.equal(report.payload.data.summary.needsReviewRunCount,1);
  assert.equal(report.payload.data.summary.openExceptionCount,2);
  assert.equal(report.payload.data.totalExceptions,2);
  assert.equal(report.payload.data.exposureByCurrency[0].currency,"INR");
  assert.equal(report.payload.data.exposureByCurrency[0].openDetectedExposure,"145.00");
  const events=await call("/api/v1/audit?action=invoice.submitted",{token:owner.accessToken});
  assert.equal(events.status,200,JSON.stringify(events.payload));
  assert.ok(events.payload.data.total>=1);
  assert.ok(events.payload.data.items.some(item=>item.resourceId===invoice.payload.data.id));
  await withTenant(reader.tenant.id,client=>client.query(
    "UPDATE memberships SET role='viewer' WHERE tenant_id=$1 AND user_id=$2",
    [reader.tenant.id,reader.user.id]
  ),reader.user.id);
  const noAudit=await call("/api/v1/audit",{token:reader.accessToken});
  assert.equal(noAudit.status,403);
  const emptyReport=await call("/api/v1/reports/spendguard",{token:reader.accessToken});
  assert.equal(emptyReport.status,200);
  assert.equal(emptyReport.payload.data.summary.invoiceCount,0);
});
