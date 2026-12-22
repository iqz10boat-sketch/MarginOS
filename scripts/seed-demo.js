import {randomUUID} from "node:crypto";

const API=(process.env.MARGINOS_API_URL??"http://localhost:4000/api/v1").replace(/\/$/,"");
const email=process.env.MARGINOS_DEMO_EMAIL;
const password=process.env.MARGINOS_DEMO_PASSWORD;
const organisationName=process.env.MARGINOS_DEMO_ORGANISATION??"MarginOS Synthetic Demo";
const runId=(process.env.MARGINOS_DEMO_RUN_ID??randomUUID()).replace(/[^a-zA-Z0-9-]/g,"").slice(0,24);
const prefix="SYN-"+runId;
if(!email||!password||password.length<12){
  console.error("Set MARGINOS_DEMO_EMAIL and MARGINOS_DEMO_PASSWORD (minimum 12 characters).");
  process.exit(1);
}

let token;
async function api(path,{method="GET",body,headers={}}={}){
  const h=new Headers(headers);
  if(token)h.set("Authorization","Bearer "+token);
  if(body!==undefined)h.set("Content-Type","application/json");
  const response=await fetch(API+path,{method,headers:h,body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(15000)});
  const payload=await response.json().catch(()=>({}));
  if(!response.ok)throw new Error("HTTP "+response.status+" "+method+" "+path+": "+(payload.error?.message??payload.message??"request failed"));
  return payload.data??payload;
}

async function authenticate(){
  try{
    token=(await api("/auth/login",{method:"POST",body:{email,password}})).accessToken;
    console.log("Signed in to existing local demo workspace.");
  }catch(error){
    if(!String(error.message).includes("HTTP 401"))throw error;
    token=(await api("/auth/register",{method:"POST",body:{organisationName,email,password}})).accessToken;
    console.log("Created a local demo workspace.");
  }
  if(!token)throw new Error("Authentication response did not include accessToken.");
}

const ids={};
async function seedSpendGuard(){
  const vendor=await api("/vendors",{method:"POST",body:{
    name:"Synthetic Fleet Vendor "+runId,taxId:null,
    email:"accounts+"+runId+"@example.test",defaultCurrency:"INR"
  }});
  ids.vendor=vendor.id;
  const po=await api("/purchase-orders",{method:"POST",body:{
    vendorId:vendor.id,poNumber:prefix+"-PO",orderDate:"2026-12-01",currency:"INR",
    lines:[{description:"Last-mile delivery",quantity:"10.0000",unitPrice:"100.0000"}]
  }});
  const line=po.lines[0];ids.purchaseOrder=po.id;
  await api("/goods-received",{method:"POST",body:{
    purchaseOrderId:po.id,receiptNumber:prefix+"-GRN",
    lines:[{purchaseOrderLineId:line.id,acceptedQuantity:"8.0000",rejectedQuantity:"0.0000"}]
  }});
  const invoice=await api("/invoices",{method:"POST",body:{
    vendorId:vendor.id,purchaseOrderId:po.id,invoiceNumber:prefix+"-INV",
    invoiceDate:"2026-12-03",currency:"INR",subtotal:"945.00",
    taxTotal:"0.00",additionalCharges:"0.00",totalAmount:"945.00",
    lines:[{purchaseOrderLineId:line.id,description:"Last-mile delivery",quantity:"9.0000",unitPrice:"105.0000",taxAmount:"0.00"}]
  }});
  ids.invoice=invoice.id;
  const recon=await api("/invoices/"+invoice.id+"/reconcile",{
    method:"POST",headers:{"Idempotency-Key":prefix+"-reconcile"},body:{}
  });
  ids.reconciliation=recon.id;
}

async function seedCostAndOps(){
  const completed=[],failed=[];
  for(let i=0;i<8;i++){
    const day=String(2+i).padStart(2,"0");
    const result=await api("/costs/activities",{method:"POST",body:{
      sourceSystem:"marginos-synthetic-demo",sourceRecordId:prefix+"-delivery-complete-"+i,
      activityType:"delivery",status:"completed",
      activityTimestamp:"2026-12-"+day+"T08:00:00.000Z",
      completedAt:"2026-12-"+day+"T10:00:00.000Z",
      city:"Hyderabad",warehouse:"HYD-01",vendorId:ids.vendor,productCategory:"home-appliance"
    }});
    completed.push(result.activity);
  }
  for(let i=0;i<2;i++){
    const day=String(10+i).padStart(2,"0");
    const result=await api("/costs/activities",{method:"POST",body:{
      sourceSystem:"marginos-synthetic-demo",sourceRecordId:prefix+"-delivery-failed-"+i,
      activityType:"delivery",status:"failed",
      activityTimestamp:"2026-12-"+day+"T08:00:00.000Z",completedAt:null,
      city:"Hyderabad",warehouse:"HYD-01",vendorId:ids.vendor,productCategory:"home-appliance"
    }});
    failed.push(result.activity);
  }
  await api("/costs/records",{method:"POST",body:{
    sourceSystem:"marginos-synthetic-demo",sourceRecordId:prefix+"-direct-cost",
    occurredOn:"2026-12-10",category:"vendor-delivery-cost",
    description:"Synthetic direct cost linked to a completed delivery",
    amount:"12000.00",currency:"INR",costScope:"direct",
    activityType:"delivery",activityId:completed[0].id,city:"Hyderabad",
    warehouse:"HYD-01",vendorId:ids.vendor
  }});
  await api("/costs/records",{method:"POST",body:{
    sourceSystem:"marginos-synthetic-demo",sourceRecordId:prefix+"-shared-cost",
    occurredOn:"2026-12-10",category:"shared-fuel-pool",
    description:"Synthetic shared delivery fuel cost",
    amount:"48000.00",currency:"INR",costScope:"shared",
    activityType:"delivery",allocationBasis:"completed_activities",
    city:"Hyderabad",warehouse:"HYD-01",vendorId:ids.vendor
  }});
  await api("/costs/budgets",{method:"POST",body:{
    city:"Hyderabad",activityType:"delivery",periodStart:"2026-12-01",
    periodEnd:"2026-12-31",currency:"INR",plannedAmount:"55000.00"
  }});
  const costMetric=await api("/costs/metrics/calculate",{method:"POST",body:{
    city:"Hyderabad",activityType:"delivery",periodStart:"2026-12-01",
    periodEnd:"2026-12-31",currency:"INR"
  }});
  ids.costMetric=costMetric.id;

  for(let i=0;i<failed.length;i++){
    const day=String(11+i).padStart(2,"0");
    await api("/operations/events",{method:"POST",body:{
      entityType:"delivery_task",entityId:failed[i].id,eventType:"TASK_FAILED",
      eventTimestamp:"2026-12-"+day+"T10:00:00.000Z",
      sourceSystem:"marginos-synthetic-demo",sourceEventId:prefix+"-ops-event-"+i,
      sourceRecordId:prefix+"-delivery-failed-"+i,correlationId:prefix+"-delivery-chain",
      schemaVersion:"1.0",
      attributes:{customerImpact:true,financialExposure:"1200.00",currency:"INR",
        vendorId:ids.vendor,costActivityId:failed[i].id,city:"Hyderabad",
        reason:i===0?"recipient_unavailable":"vehicle_breakdown"}
    }});
  }
}

async function seedGrowth(){
  const channel=await api("/growth/channels",{method:"POST",body:{
    channelCode:"synthetic-paid-search-"+runId,name:"Synthetic Paid Search"
  }});
  const campaign=await api("/growth/campaigns",{method:"POST",body:{
    channelId:channel.id,campaignCode:"synthetic-campaign-"+runId,
    name:"Synthetic Rental Acquisition Campaign"
  }});
  ids.campaign=campaign.id;
  await api("/growth/spend",{method:"POST",body:{
    campaignId:campaign.id,sourceSystem:"marginos-synthetic-demo",
    sourceRecordId:prefix+"-marketing-spend",occurredOn:"2026-12-05",
    amount:"120000.00",currency:"INR",city:"Hyderabad"
  }});
  const acquisitions=[];
  for(let i=0;i<12;i++){
    const day=String(5+(i%9)).padStart(2,"0");
    const result=await api("/growth/acquisitions",{method:"POST",body:{
      pseudonymousCustomerKey:"synthetic-customer-"+runId+"-"+i,
      sourceSystem:"marginos-synthetic-demo",sourceRecordId:prefix+"-acquisition-"+i,
      acquiredAt:"2026-12-"+day,city:"Hyderabad",productCategory:"home-appliance-rental",
      attributionMethod:"last_touch",attributions:[{campaignId:campaign.id,weight:"1.00000000"}]
    }});
    acquisitions.push(result.acquisition);
  }
  for(let i=0;i<acquisitions.length;i++){
    const active=i<10;
    await api("/growth/economics",{method:"POST",body:{
      acquisitionId:acquisitions[i].id,sourceSystem:"synthetic-subscription-ledger",
      sourceRecordId:prefix+"-economics-"+i,monthStart:"2027-01-01",
      subscriptionRevenue:active?"5000.00":"0.00",
      variableCosts:active?"3200.00":"0.00",currency:"INR",
      status:active?"active":"cancelled"
    }});
  }
  const growthMetric=await api("/growth/metrics/calculate",{method:"POST",body:{
    campaignId:campaign.id,acquisitionPeriodStart:"2026-12-01",
    acquisitionPeriodEnd:"2026-12-31",contributionMonth:"2027-01-01",
    currency:"INR",city:"Hyderabad"
  }});
  ids.growthMetric=growthMetric.id;
}

async function seedScenarioAndCopilot(){
  const scenario=await api("/scenarios/run",{method:"POST",body:{
    name:"Synthetic reduction in delivery failures",
    description:"A what-if scenario using the synthetic Hyderabad delivery cost baseline.",
    baselineMetricRunId:ids.costMetric,currency:"INR",
    failedActivities:"2",costPerFailedActivity:"1200.00",
    revenuePerCompletedActivity:"18000.00",demandChangePercent:"5",
    failureRateReductionPoints:"5",vendorRateChangePercent:"-3",
    sharedCostChangePercent:"1",revenueChangePercent:"0"
  }});
  ids.scenario=scenario.id;
  for(const question of [
    "Which vendors have the largest invoice discrepancies?",
    "Show the highest priority delivery failures",
    "Which campaigns have the fastest CAC payback?",
    "Compare the latest what-if scenarios"
  ]){
    const answer=await api("/copilot/ask",{method:"POST",body:{question}});
    console.log("\n"+question+"\n"+answer.answer);
  }
}

await authenticate();
console.log("Creating synthetic MarginOS records only (not Rentomojo or customer production data).");
await seedSpendGuard();
await seedCostAndOps();
await seedGrowth();
await seedScenarioAndCopilot();
console.log("\nSynthetic demo seed completed:");
console.log(JSON.stringify({runId,records:ids},null,2));
console.log("Use a dedicated local demo tenant. A new run adds another synthetic dataset.");
