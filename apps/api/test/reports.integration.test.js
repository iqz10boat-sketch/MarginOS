import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";

test("Reports create immutable tenant-scoped cross-domain snapshots", {
  skip: process.env.RUN_DB_INTEGRATION_TESTS !== "true"
}, async (t) => {
  const { createApp } = await import("../src/app.js");
  const { pool, withTenant } = await import("../src/db/pool.js");
  const server = createApp().listen(0,"127.0.0.1");
  await once(server,"listening");
  const base = "http://127.0.0.1:" + server.address().port;
  t.after(async () => { await new Promise(resolve=>server.close(resolve)); await pool.end(); });

  async function call(path,{method="GET",body,token}={}) {
    const headers = new Headers();
    if(token)headers.set("Authorization","Bearer "+token);
    if(body!==undefined)headers.set("Content-Type","application/json");
    const response=await fetch(base+path,{method,headers,body:body===undefined?undefined:JSON.stringify(body)});
    return {status:response.status,payload:await response.json().catch(()=>({}))};
  }

  const first=await call("/api/v1/auth/register",{method:"POST",body:{
    organisationName:"Reports Test",email:"reports-"+randomUUID()+"@example.test",
    password:"Test-password-2026-strong"
  }});
  assert.equal(first.status,201);
  const owner=first.payload.data;
  const report=await call("/api/v1/reports/runs",{method:"POST",token:owner.accessToken,body:{
    reportType:"workspace_summary",name:"Q4 workspace snapshot",
    from:"2026-10-01T00:00:00.000Z",to:"2026-12-31T23:59:59.999Z"
  }});
  assert.equal(report.status,201,JSON.stringify(report.payload));
  assert.equal(report.payload.data.reportType,"workspace_summary");
  assert.ok(report.payload.data.results.finance);
  assert.ok(report.payload.data.results.growth);
  assert.ok(report.payload.data.results.operations);
  assert.ok(Array.isArray(report.payload.data.sourceLineage.costMetricRunIds));
  const history=await call("/api/v1/reports/runs",{token:owner.accessToken});
  assert.equal(history.status,200);assert.equal(history.payload.data.total,1);
  const detail=await call("/api/v1/reports/runs/"+report.payload.data.id,{token:owner.accessToken});
  assert.equal(detail.status,200);
  assert.equal(detail.payload.data.results.growth.acquisitionEventCount,0);
  const invalid=await call("/api/v1/reports/runs",{method:"POST",token:owner.accessToken,body:{
    reportType:"workspace_summary",name:"Invalid dates",
    from:"2026-12-31T00:00:00.000Z",to:"2026-12-01T00:00:00.000Z"
  }});
  assert.equal(invalid.status,400);

  const second=await call("/api/v1/auth/register",{method:"POST",body:{
    organisationName:"Other Reports",email:"reports-other-"+randomUUID()+"@example.test",
    password:"Test-password-2026-strong"
  }});
  assert.equal(second.status,201);
  const hidden=await call("/api/v1/reports/runs/"+report.payload.data.id,{token:second.payload.data.accessToken});
  assert.equal(hidden.status,404);
  await assert.rejects(withTenant(owner.tenant.id,client=>client.query(
    "UPDATE report_runs SET name='changed' WHERE tenant_id=$1 AND id=$2",
    [owner.tenant.id,report.payload.data.id]
  ),owner.user.id),/report runs are immutable snapshots/);
});
