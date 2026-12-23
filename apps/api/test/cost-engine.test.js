import test from "node:test";
import assert from "node:assert/strict";
import {calculateCostMetrics} from "../src/services/cost-engine.js";

test("cost per completed activity uses completed denominator and matched currency",()=>{
  const result=calculateCostMetrics({
    currency:"INR",periodStart:"2026-12-01",periodEnd:"2026-12-31",activityType:"delivery",
    records:[
      {id:"direct-1",currency:"INR",cost_scope:"direct",amount:"100.00",category:"partner"},
      {id:"shared-1",currency:"INR",cost_scope:"shared",amount:"300.00",category:"fuel"},
      {id:"foreign-1",currency:"USD",cost_scope:"shared",amount:"500.00",category:"other"}
    ],
    activities:[
      {id:"a1",status:"completed",completed_at:"2026-12-02"},
      {id:"a2",status:"completed",completed_at:"2026-12-03"},
      {id:"a3",status:"failed",completed_at:null},
      {id:"a4",status:"cancelled",completed_at:null}
    ],
    budget:{id:"b1",currency:"INR",planned_amount:"350.00"}
  });
  assert.equal(result.directCost,"100.00");
  assert.equal(result.sharedCost,"300.00");
  assert.equal(result.totalAttributableCost,"400.00");
  assert.equal(result.completedActivityCount,2);
  assert.equal(result.costPerCompletedActivity,"200.0000");
  assert.equal(result.costVariance,"50.00");
  assert.equal(result.foreignCurrencyRecordCount,1);
});
test("zero completed activities does not divide by zero",()=>{
  const result=calculateCostMetrics({
    records:[{id:"c1",currency:"INR",cost_scope:"direct",amount:"20.00",category:"fuel"}],
    activities:[{id:"a1",status:"failed",completed_at:null}],
    currency:"INR",periodStart:"2026-12-01",periodEnd:"2026-12-31",activityType:"delivery"
  });
  assert.equal(result.status,"no_completed_activity_denominator");
  assert.equal(result.costPerCompletedActivity,null);
});
test("source lineage separates included and foreign-currency cost rows",()=>{
  const result=calculateCostMetrics({
    records:[
      {id:"inr",currency:"INR",cost_scope:"shared",amount:"10.00",category:"ops"},
      {id:"usd",currency:"USD",cost_scope:"shared",amount:"10.00",category:"ops"}
    ],activities:[],currency:"INR",periodStart:"2026-12-01",periodEnd:"2026-12-31",activityType:"pickup"
  });
  assert.deepEqual(result.sourceLineage.costRecordIds,["inr"]);
  assert.deepEqual(result.sourceLineage.excludedCurrencyRecordIds,["usd"]);
});
