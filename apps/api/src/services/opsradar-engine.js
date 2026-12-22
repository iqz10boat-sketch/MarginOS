import Decimal from "decimal.js";
const failureTypes=new Set(["TASK_FAILED","DELIVERY_FAILED","PICKUP_FAILED","SERVICE_FAILED"]);
const base={low:20,medium:45,high:70,critical:90};
function decimalAttribute(attributes,key){
  const value=attributes?.[key];
  if(typeof value!=="string"||!value.trim())return null;
  try{const parsed=new Decimal(value);return parsed.isFinite()&&parsed.gte(0)?parsed:null;}
  catch{return null;}
}
export function classifyOperationalEvent(event,priorFailureCount=0){
  const a=event.attributes??{},findings=[];
  if(failureTypes.has(event.eventType)){
    findings.push({code:"TASK_FAILURE",severity:"high",recommendation:"Review the source task outcome, identify the immediate failure reason and record the corrective action."});
    if(priorFailureCount+1>=2)findings.push({code:"REPEATED_FAILURE",severity:"critical",recommendation:"Review the related failure sequence and assign a corrective action before dispatching more work to the same flow."});
  }
  if(event.eventType==="SLA_BREACHED"){
    const late=decimalAttribute(a,"minutesLate");
    findings.push({code:"SLA_BREACH",severity:late?.gte(60)?"critical":"high",recommendation:"Review the SLA timeline and source events, then record the recovery action and accountable owner."});
  }
  if(event.eventType==="TASK_DELAYED"){
    const late=decimalAttribute(a,"minutesLate");
    if(late?.gte(15))findings.push({code:"DELAYED_TASK",severity:late.gte(60)?"high":"medium",recommendation:"Check dispatch, travel and hand-off events and document an evidence-backed completion estimate."});
  }
  if(event.eventType==="VEHICLE_IDLE"){
    const duration=decimalAttribute(a,"durationMinutes");
    if(duration?.gte(30))findings.push({code:"VEHICLE_IDLE",severity:duration.gte(120)?"high":"medium",recommendation:"Verify vehicle availability and trip events, then investigate the recorded idle interval."});
  }
  if(event.eventType==="OUT_OF_STOCK")findings.push({code:"OUT_OF_STOCK",severity:"medium",recommendation:"Verify the warehouse stock event and decide whether the affected work should be rescheduled or supplied from an approved alternative."});
  if(event.eventType==="TASK_CANCELLED")findings.push({code:"TASK_CANCELLED",severity:"medium",recommendation:"Review the cancellation reason and check for downstream customer, vendor and cost records requiring reconciliation."});
  return findings;
}
export function scoreOperationalException({severity,attributes={},repeated=false}){
  const factors={
    severityBase:base[severity]??base.low,
    customerImpact:attributes.customerImpact===true?10:0,
    repeatedOccurrence:repeated?10:0,
    financialExposurePresent:decimalAttribute(attributes,"financialExposure")?.gt(0)?5:0
  };
  const score=Math.min(100,Object.values(factors).reduce((sum,value)=>sum+value,0));
  return {score,factors:{...factors,total:score}};
}
