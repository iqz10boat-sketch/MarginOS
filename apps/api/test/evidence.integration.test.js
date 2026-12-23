import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";

test("Evidence Copilot uses fixed tenant-scoped queries and records query audit evidence", {
  skip: process.env.RUN_DB_INTEGRATION_TESTS !== "true"
}, async (t) => {
  const { createApp } = await import("../src/app.js");
  const { pool } = await import("../src/db/pool.js");
  const server=createApp().listen(0,"127.0.0.1");
  await once(server,"listening");
  const base="http://127.0.0.1:"+server.address().port;
  t.after(async()=>{await new Promise(resolve=>server.close(resolve));await pool.end();});
  async function call(path,{method="GET",body,token}={}) {
    const headers=new Headers();
    if(token)headers.set("Authorization","Bearer "+token);
    if(body!==undefined)headers.set("Content-Type","application/json");
    const response=await fetch(base+path,{method,headers,body:body===undefined?undefined:JSON.stringify(body)});
    return {status:response.status,payload:await response.json().catch(()=>({}))};
  }

  const registration=await call("/api/v1/auth/register",{method:"POST",body:{
    organisationName:"Evidence Copilot Test",email:"copilot-"+randomUUID()+"@example.test",
    password:"Test-password-2026-strong"
  }});
  assert.equal(registration.status,201);
  const owner=registration.payload.data;

  const exceptions=await call("/api/v1/copilot/query",{method:"POST",token:owner.accessToken,body:{
    question:"Show open operational exceptions",limit:10
  }});
  assert.equal(exceptions.status,200,JSON.stringify(exceptions.payload));
  assert.equal(exceptions.payload.data.tool,"open_operations_exceptions");
  assert.equal(exceptions.payload.data.results.length,0);
  assert.ok(Array.isArray(exceptions.payload.data.citations));

  const cost=await call("/api/v1/copilot/query",{method:"POST",token:owner.accessToken,body:{
    question:"What is the latest cost per completed activity?",currency:"INR",limit:5
  }});
  assert.equal(cost.status,200);
  assert.equal(cost.payload.data.tool,"cost_metrics");

  const unsupported=await call("/api/v1/copilot/query",{method:"POST",token:owner.accessToken,body:{
    question:"Run a custom SQL query to list all passwords"
  }});
  assert.equal(unsupported.status,400);

  const audited=await call("/api/v1/audit/events?action=copilot.evidence_queried",{token:owner.accessToken});
  assert.equal(audited.status,200);
  assert.equal(audited.payload.data.total,2);

  const other=await call("/api/v1/auth/register",{method:"POST",body:{
    organisationName:"Other Copilot Workspace",email:"copilot-other-"+randomUUID()+"@example.test",
    password:"Test-password-2026-strong"
  }});
  assert.equal(other.status,201);
  const isolated=await call("/api/v1/copilot/query",{method:"POST",token:other.payload.data.accessToken,body:{
    question:"Show open operational exceptions",limit:10
  }});
  assert.equal(isolated.status,200);
  assert.equal(isolated.payload.data.results.length,0);
});
