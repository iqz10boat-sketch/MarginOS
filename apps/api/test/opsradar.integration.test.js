import test from "node:test";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {once} from "node:events";

test("OpsRadar ingests immutable idempotent events, correlates failures and requires human resolution",{
  skip:process.env.RUN_DB_INTEGRATION_TESTS!=="true"
},async(t)=>{
  const {createApp}=await import("../src/app.js");
  const {pool,withTenant}=await import("../src/db/pool.js");
  const server=createApp().listen(0,"127.0.0.1");await once(server,"listening");
  const base="http://127.0.0.1:"+server.address().port;
  t.after(async()=>{await new Promise(resolve=>server.close(resolve));await pool.end();});
  async function call(path,{method="GET",body,token}={}){
    const headers=new Headers();if(token)headers.set("Authorization","Bearer "+token);
    if(body!==undefined)headers.set("Content-Type","application/json");
    const response=await fetch(base+path,{method,headers,body:body===undefined?undefined:JSON.stringify(body)});
    return {status:response.status,payload:await response.json().catch(()=>({}))};
  }
  async function register(label){
    const response=await call("/api/v1/auth/register",{method:"POST",body:{
      organisationName:"OpsRadar "+label,email:"ops-"+label+"-"+randomUUID()+"@example.test",password:"Test-password-2026-strong"
    }});
    assert.equal(response.status,201,JSON.stringify(response.payload));return response.payload.data;
  }
  const ownerA=await register("A"),ownerB=await register("B");
  const correlationId="CHAIN-"+randomUUID();
  const firstEvent={
    entityType:"delivery_task",entityId:"DELIVERY-"+randomUUID(),eventType:"TASK_FAILED",
    eventTimestamp:"2026-12-22T10:00:00.000Z",sourceSystem:"integration-source",
    sourceEventId:"event-1-"+randomUUID(),sourceRecordId:"record-1-"+randomUUID(),
    correlationId,schemaVersion:"1.0",
    attributes:{customerImpact:true,financialExposure:"1500.00",currency:"INR",reason:"vehicle_breakdown"}
  };
  const first=await call("/api/v1/operations/events",{method:"POST",token:ownerA.accessToken,body:firstEvent});
  assert.equal(first.status,201,JSON.stringify(first.payload));assert.equal(first.payload.data.duplicate,false);
  assert.equal(first.payload.data.exceptions.length,1);assert.equal(first.payload.data.exceptions[0].code,"TASK_FAILURE");
  const replay=await call("/api/v1/operations/events",{method:"POST",token:ownerA.accessToken,body:firstEvent});
  assert.equal(replay.status,200);assert.equal(replay.payload.data.duplicate,true);
  assert.equal(replay.payload.data.event.id,first.payload.data.event.id);
  const conflictReplay=await call("/api/v1/operations/events",{method:"POST",token:ownerA.accessToken,body:{
    ...firstEvent,attributes:{customerImpact:false,financialExposure:"1500.00"}
  }});
  assert.equal(conflictReplay.status,409);
  const secondEvent={
    ...firstEvent,entityId:"DELIVERY-SECOND-"+randomUUID(),sourceEventId:"event-2-"+randomUUID(),
    sourceRecordId:"record-2-"+randomUUID(),eventTimestamp:"2026-12-22T10:30:00.000Z"
  };
  const second=await call("/api/v1/operations/events",{method:"POST",token:ownerA.accessToken,body:secondEvent});
  assert.equal(second.status,201,JSON.stringify(second.payload));
  assert.ok(second.payload.data.exceptions.some(item=>item.code==="REPEATED_FAILURE"));
  const list=await call("/api/v1/operations/exceptions?status=open",{token:ownerA.accessToken});
  assert.equal(list.status,200);
  const repeated=list.payload.data.items.find(item=>item.code==="REPEATED_FAILURE");assert.ok(repeated);
  const detail=await call("/api/v1/operations/exceptions/"+repeated.id,{token:ownerA.accessToken});
  assert.equal(detail.status,200);assert.ok(detail.payload.data.evidence.relatedEvents.length>=1);
  const foreign=await call("/api/v1/operations/exceptions/"+repeated.id,{token:ownerB.accessToken});
  assert.equal(foreign.status,404);
  const resolved=await call("/api/v1/operations/exceptions/"+repeated.id+"/resolve",{
    method:"POST",token:ownerA.accessToken,body:{
      resolution:"resolved",resolutionNote:"Reviewed both source events and assigned a documented corrective action."
    }
  });
  assert.equal(resolved.status,200,JSON.stringify(resolved.payload));assert.equal(resolved.payload.data.status,"resolved");
  await assert.rejects(withTenant(ownerA.tenant.id,client=>client.query(
    "UPDATE operational_events SET event_type='TASK_COMPLETED' WHERE tenant_id=$1 AND id=$2",
    [ownerA.tenant.id,first.payload.data.event.id]
  ),ownerA.user.id),/append-only/);
});
