import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";

test("Executive Overview aggregates tenant evidence and filters sections and import counts by role", {
  skip: process.env.RUN_DB_INTEGRATION_TESTS !== "true"
}, async t => {
  const { createApp } = await import("../src/app.js");
  const { pool, withTenant } = await import("../src/db/pool.js");
  const server = createApp().listen(0,"127.0.0.1");
  await once(server,"listening");
  const base = "http://127.0.0.1:" + server.address().port;
  t.after(async () => { await new Promise(resolve => server.close(resolve)); await pool.end(); });

  async function call(path,{method="GET",body,token}={}) {
    const headers = new Headers();
    if(token) headers.set("Authorization","Bearer "+token);
    if(body!==undefined) headers.set("Content-Type","application/json");
    const response = await fetch(base+path,{method,headers,body:body===undefined?undefined:JSON.stringify(body)});
    return {status:response.status,payload:await response.json().catch(()=>({}))};
  }
  async function register(label) {
    const response=await call("/api/v1/auth/register",{method:"POST",body:{
      organisationName:"Overview "+label,
      email:"overview-"+label+"-"+randomUUID()+"@example.test",
      password:"Test-password-2026-strong"
    }});
    assert.equal(response.status,201,JSON.stringify(response.payload));
    return response.payload.data;
  }

  const owner=await register("owner");
  const other=await register("other");
  const event={
    entityType:"delivery_task",entityId:"OVERVIEW-"+randomUUID(),eventType:"TASK_FAILED",
    eventTimestamp:"2026-12-23T10:00:00.000Z",sourceSystem:"overview-integration",
    sourceEventId:"event-"+randomUUID(),sourceRecordId:"record-"+randomUUID(),
    correlationId:"overview-"+randomUUID(),schemaVersion:"1.0",
    attributes:{customerImpact:true,financialExposure:"250.00",currency:"INR",reason:"test_failure"}
  };
  const ingested=await call("/api/v1/operations/events",{method:"POST",token:owner.accessToken,body:event});
  assert.equal(ingested.status,201,JSON.stringify(ingested.payload));
  assert.equal(ingested.payload.data.exceptions.length,1);

  const channel=await call("/api/v1/growth/channels",{method:"POST",token:owner.accessToken,
    body:{channelCode:"overview-paid",name:"Overview Paid"}});
  assert.equal(channel.status,201,JSON.stringify(channel.payload));
  const campaign=await call("/api/v1/growth/campaigns",{method:"POST",token:owner.accessToken,
    body:{channelId:channel.payload.data.id,campaignCode:"overview-campaign",name:"Overview Campaign"}});
  assert.equal(campaign.status,201,JSON.stringify(campaign.payload));

  const opsCsv="entityType,entityId,eventType,eventTimestamp,sourceSystem,sourceEventId,sourceRecordId\n"+
    "delivery_task,CSV-DELIVERY,TASK_FAILED,2026-12-23T11:00:00Z,overview-csv,ops-event-1,ops-record-1\n";
  const opsBatch=await call("/api/v1/imports/batches",{method:"POST",token:owner.accessToken,
    body:{sourceType:"ops_event",fileName:"ops.csv",csvText:opsCsv}});
  assert.equal(opsBatch.status,201,JSON.stringify(opsBatch.payload));

  const growthCsv="campaignId,sourceSystem,sourceRecordId,occurredOn,amount,currency\n"+
    campaign.payload.data.id+",overview-csv,growth-spend-1,2026-12-23,300.00,INR\n";
  const growthBatch=await call("/api/v1/imports/batches",{method:"POST",token:owner.accessToken,
    body:{sourceType:"growth_spend",fileName:"growth.csv",csvText:growthCsv}});
  assert.equal(growthBatch.status,201,JSON.stringify(growthBatch.payload));

  const ownerOverview=await call("/api/v1/overview",{token:owner.accessToken});
  assert.equal(ownerOverview.status,200,JSON.stringify(ownerOverview.payload));
  const all=ownerOverview.payload.data;
  assert.ok(all.generatedAt);
  assert.ok(all.sections.spend&&all.sections.operations&&all.sections.cost&&all.sections.growth&&all.sections.scenarios);
  assert.equal(all.sections.operations.summary.openExceptionCount,1);
  assert.equal(all.sections.operations.summary.eventCount,1);
  assert.equal(all.sections.imports.summary.totalBatches,2);
  assert.equal(all.sections.imports.summary.readyCount,2);

  const otherOverview=await call("/api/v1/overview",{token:other.accessToken});
  assert.equal(otherOverview.status,200,JSON.stringify(otherOverview.payload));
  assert.equal(otherOverview.payload.data.sections.operations.summary.eventCount,0);
  assert.equal(otherOverview.payload.data.sections.operations.summary.openExceptionCount,0);
  assert.equal(otherOverview.payload.data.sections.imports.summary.totalBatches,0);

  await withTenant(owner.tenant.id,client=>client.query(
    "UPDATE memberships SET role='operations_manager' WHERE tenant_id=$1 AND user_id=$2",
    [owner.tenant.id,owner.user.id]
  ),owner.user.id);
  const managerOverview=await call("/api/v1/overview",{token:owner.accessToken});
  assert.equal(managerOverview.status,200,JSON.stringify(managerOverview.payload));
  const limited=managerOverview.payload.data.sections;
  assert.ok(limited.spend&&limited.operations&&limited.cost&&limited.scenarios&&limited.imports);
  assert.equal(limited.growth,undefined);
  assert.equal(limited.imports.summary.totalBatches,1);
  assert.equal(limited.imports.latestBatches[0].sourceType,"ops_event");
});
