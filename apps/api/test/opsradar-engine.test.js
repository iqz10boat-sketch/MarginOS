import test from "node:test";
import assert from "node:assert/strict";
import {classifyOperationalEvent,scoreOperationalException} from "../src/services/opsradar-engine.js";
test("delay rule ignores values below fifteen minutes",()=>assert.deepEqual(classifyOperationalEvent({eventType:"TASK_DELAYED",attributes:{minutesLate:"14.99"}}),[]));
test("SLA breach becomes critical at sixty minutes",()=>{
  const result=classifyOperationalEvent({eventType:"SLA_BREACHED",attributes:{minutesLate:"60"}});
  assert.equal(result[0].code,"SLA_BREACH");assert.equal(result[0].severity,"critical");
});
test("repeated failures create a separate evidence-priority finding",()=>{
  const findings=classifyOperationalEvent({eventType:"TASK_FAILED",attributes:{}},1);
  assert.deepEqual(findings.map(item=>item.code),["TASK_FAILURE","REPEATED_FAILURE"]);
  const score=scoreOperationalException({severity:"critical",attributes:{customerImpact:true,financialExposure:"1500.00"},repeated:true});
  assert.equal(score.score,100);
  assert.deepEqual(score.factors,{severityBase:90,customerImpact:10,repeatedOccurrence:10,financialExposurePresent:5,total:100});
});
test("vehicle idle needs thirty minutes before raising a finding",()=>{
  assert.deepEqual(classifyOperationalEvent({eventType:"VEHICLE_IDLE",attributes:{durationMinutes:"29.99"}}),[]);
  assert.equal(classifyOperationalEvent({eventType:"VEHICLE_IDLE",attributes:{durationMinutes:"30"}})[0].code,"VEHICLE_IDLE");
});
