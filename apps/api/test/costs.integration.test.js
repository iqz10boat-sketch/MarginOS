import test from "node:test";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {once} from "node:events";

test("Cost Intelligence stores direct/shared costs and reproducible metric snapshots",{
  skip:process.env.RUN_DB_INTEGRATION_TESTS!=="true"
},async(t)=>{
  const {createApp}=await import("../src/app.js");
  const {pool}=await import("../src/db/pool.js");
  const server=createApp().listen(0,"127.0.0.1");await once(server,"listening");
  const base="http://127.0.0.1:"+server.address().port;
  t.after(async()=>{await new Promise(resolve=>server.close(resolve));await pool.end();});
  async function call(path,{method="GET",body,token}={}){
    const headers=new Headers();if(token)headers.set("Authorization","Bearer "+token);
    if(body!==undefined)headers.set("Content-Type","application/json");
    const response=await fetch(base+path,{method,headers,body:body===undefined?undefined:JSON.stringify(body)});
    return {status:response.status,payload:await response.json().catch(()=>({}))};
  }
  const registration=await call("/api/v1/auth/register",{method:"POST",body:{
    organisationName:"Cost Intelligence Test",email:"cost-"+randomUUID()+"@example.test",
    password:"Test-password-2026-strong"
  }});
  assert.equal(registration.status,201,JSON.stringify(registration.payload));
  const token=registration.payload.data.accessToken;
  const activities=[];
  for(let i=0;i<3;i++){
    const status=i===2?"failed":"completed";
    const activity=await call("/api/v1/costs/activities",{method:"POST",token,body:{
      sourceSystem:"cost-test",sourceRecordId:"activity-"+randomUUID(),
      activityType:"delivery",status,
      activityTimestamp:"2026-12-0"+(i+2)+"T09:00:00.000Z",
      completedAt:status==="completed"?"2026-12-0"+(i+2)+"T10:00:00.000Z":null,
      city:"Hyderabad",warehouse:"HYD-01"
    }});
    assert.equal(activity.status,201,JSON.stringify(activity.payload));
    activities.push(activity.payload.data.activity);
  }
  const directBody={
    sourceSystem:"cost-test",sourceRecordId:"direct-"+randomUUID(),occurredOn:"2026-12-02",
    category:"delivery_partner",description:"Direct activity cost",amount:"100.00",currency:"INR",
    costScope:"direct",activityType:"delivery",activityId:activities[0].id
  };
  const direct=await call("/api/v1/costs/records",{method:"POST",token,body:directBody});
  assert.equal(direct.status,201,JSON.stringify(direct.payload));
  const sharedBody={
    sourceSystem:"cost-test",sourceRecordId:"shared-"+randomUUID(),occurredOn:"2026-12-02",
    category:"fuel",description:"Shared delivery fuel pool",amount:"300.00",currency:"INR",
    costScope:"shared",activityType:"delivery",allocationBasis:"completed_activities",city:"Hyderabad"
  };
  const shared=await call("/api/v1/costs/records",{method:"POST",token,body:sharedBody});
  assert.equal(shared.status,201,JSON.stringify(shared.payload));
  const replay=await call("/api/v1/costs/records",{method:"POST",token,body:sharedBody});
  assert.equal(replay.status,200);assert.equal(replay.payload.data.duplicate,true);
  const budget=await call("/api/v1/costs/budgets",{method:"POST",token,body:{
    city:"Hyderabad",activityType:"delivery",periodStart:"2026-12-01",periodEnd:"2026-12-31",
    currency:"INR",plannedAmount:"350.00"
  }});
  assert.equal(budget.status,201,JSON.stringify(budget.payload));
  const metric=await call("/api/v1/costs/metrics/calculate",{method:"POST",token,body:{
    city:"Hyderabad",activityType:"delivery",periodStart:"2026-12-01",periodEnd:"2026-12-31",currency:"INR"
  }});
  assert.equal(metric.status,201,JSON.stringify(metric.payload));
  assert.equal(metric.payload.data.directCost,"100.00");
  assert.equal(metric.payload.data.sharedCost,"300.00");
  assert.equal(metric.payload.data.completedActivityCount,2);
  assert.equal(metric.payload.data.costPerCompletedActivity,"200.0000");
  assert.equal(metric.payload.data.costVariance,"50.00");
  assert.equal(metric.payload.data.sourceLineage.activityIds.length,2);
});
