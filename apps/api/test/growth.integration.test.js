import test from "node:test";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {once} from "node:events";
test("GrowthPayback stores pseudonymous acquisition data and calculates cohort economics",{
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
 const registration=await call("/api/v1/auth/register",{method:"POST",body:{
  organisationName:"GrowthPayback Test",email:"growth-"+randomUUID()+"@example.test",password:"Test-password-2026-strong"
 }});
 assert.equal(registration.status,201,JSON.stringify(registration.payload));const owner=registration.payload.data;
 const channel=await call("/api/v1/growth/channels",{method:"POST",token:owner.accessToken,body:{channelCode:"paid-search",name:"Paid Search"}});
 assert.equal(channel.status,201,JSON.stringify(channel.payload));
 const campaign=await call("/api/v1/growth/campaigns",{method:"POST",token:owner.accessToken,body:{channelId:channel.payload.data.id,campaignCode:"winter-cohort",name:"Winter Acquisition"}});
 assert.equal(campaign.status,201,JSON.stringify(campaign.payload));const campaignId=campaign.payload.data.id;
 const spendBody={campaignId,sourceSystem:"growth-test",sourceRecordId:"spend-"+randomUUID(),occurredOn:"2026-12-05",amount:"1000.00",currency:"INR",city:"Hyderabad"};
 const spend=await call("/api/v1/growth/spend",{method:"POST",token:owner.accessToken,body:spendBody});
 assert.equal(spend.status,201,JSON.stringify(spend.payload));
 const replay=await call("/api/v1/growth/spend",{method:"POST",token:owner.accessToken,body:spendBody});
 assert.equal(replay.status,200);assert.equal(replay.payload.data.duplicate,true);
 const altered=await call("/api/v1/growth/spend",{method:"POST",token:owner.accessToken,body:{...spendBody,amount:"1001.00"}});
 assert.equal(altered.status,409);
 const acquisitions=[],acquisitionPayloads=[];
 for(let i=0;i<4;i++){
  const acquisitionBody={
   pseudonymousCustomerKey:"pseudo-"+randomUUID(),sourceSystem:"growth-test",sourceRecordId:"acq-"+i+"-"+randomUUID(),
   acquiredAt:"2026-12-0"+(6+i),city:"Hyderabad",productCategory:"rental",attributionMethod:"last_touch",
   attributions:[{campaignId,weight:"1.00000000"}]
  };
  const result=await call("/api/v1/growth/acquisitions",{method:"POST",token:owner.accessToken,body:acquisitionBody});
  assert.equal(result.status,201,JSON.stringify(result.payload));
  acquisitions.push(result.payload.data.acquisition);acquisitionPayloads.push(acquisitionBody);
 }
 const acquisitionReplay=await call("/api/v1/growth/acquisitions",{method:"POST",token:owner.accessToken,body:acquisitionPayloads[0]});
 assert.equal(acquisitionReplay.status,200);assert.equal(acquisitionReplay.payload.data.duplicate,true);
 const alteredAcquisition=await call("/api/v1/growth/acquisitions",{method:"POST",token:owner.accessToken,body:{...acquisitionPayloads[0],city:"Bengaluru"}});
 assert.equal(alteredAcquisition.status,409);
 const storedCustomerKey=await withTenant(owner.tenant.id,client=>client.query(
  "SELECT customer_key_hash FROM customer_acquisitions WHERE tenant_id=$1 AND source_record_id=$2",
  [owner.tenant.id,acquisitionPayloads[0].sourceRecordId]
 ),owner.user.id);
 assert.match(storedCustomerKey.rows[0].customer_key_hash,/^[a-f0-9]{64}$/);
 assert.notEqual(storedCustomerKey.rows[0].customer_key_hash,acquisitionPayloads[0].pseudonymousCustomerKey);
 const invalid=await call("/api/v1/growth/acquisitions",{method:"POST",token:owner.accessToken,body:{
  pseudonymousCustomerKey:"pseudo-invalid-key",sourceSystem:"growth-test",sourceRecordId:"bad-"+randomUUID(),
  acquiredAt:"2026-12-20",attributionMethod:"manual",attributions:[{campaignId,weight:"0.50000000"}]
 }});
 assert.equal(invalid.status,400);
 const economicsBodies=[];
 for(const row of [
  {i:0,revenue:"2000.00",cost:"1000.00",currency:"INR",status:"active"},
  {i:1,revenue:"500.00",cost:"600.00",currency:"INR",status:"cancelled"},
  {i:3,revenue:"3000.00",cost:"1000.00",currency:"USD",status:"active"}
 ]){
  const economicsBody={
   acquisitionId:acquisitions[row.i].id,sourceSystem:"subscription-export",sourceRecordId:"econ-"+row.i+"-"+randomUUID(),
   monthStart:"2027-01-01",subscriptionRevenue:row.revenue,variableCosts:row.cost,currency:row.currency,status:row.status
  };
  const result=await call("/api/v1/growth/economics",{method:"POST",token:owner.accessToken,body:economicsBody});
  assert.equal(result.status,201,JSON.stringify(result.payload));economicsBodies.push(economicsBody);
 }
 const economicsReplay=await call("/api/v1/growth/economics",{method:"POST",token:owner.accessToken,body:economicsBodies[0]});
 assert.equal(economicsReplay.status,200);assert.equal(economicsReplay.payload.data.duplicate,true);
 const alteredEconomics=await call("/api/v1/growth/economics",{method:"POST",token:owner.accessToken,body:{...economicsBodies[0],subscriptionRevenue:"2001.00"}});
 assert.equal(alteredEconomics.status,409);
 const invalidMonth=await call("/api/v1/growth/economics",{method:"POST",token:owner.accessToken,body:{
  ...economicsBodies[0],sourceRecordId:"invalid-month-"+randomUUID(),monthStart:"2027-13-01"
 }});
 assert.equal(invalidMonth.status,400);
 const emailKey=await call("/api/v1/growth/acquisitions",{method:"POST",token:owner.accessToken,body:{
  ...acquisitionPayloads[0],sourceRecordId:"pii-"+randomUUID(),pseudonymousCustomerKey:"person@example.test"
 }});
 assert.equal(emailKey.status,400);
 const metric=await call("/api/v1/growth/metrics/calculate",{method:"POST",token:owner.accessToken,body:{
  campaignId,acquisitionPeriodStart:"2026-12-01",acquisitionPeriodEnd:"2026-12-31",
  contributionMonth:"2027-01-01",currency:"INR",city:"Hyderabad"
 }});
 assert.equal(metric.status,201,JSON.stringify(metric.payload));
 assert.equal(metric.payload.data.acquiredCustomerEquivalents,"4.00000000");
 assert.equal(metric.payload.data.customerAcquisitionCost,"250.0000");
 assert.equal(metric.payload.data.weightedMonthlyContribution,"900.00");
 assert.equal(metric.payload.data.monthlyContributionPerActiveCustomer,"1000.0000");
 assert.equal(metric.payload.data.cacPaybackMonths,"0.2500");
 assert.equal(metric.payload.data.recordedRetentionRate,"50.0000");
 assert.equal(metric.payload.data.monthlyEconomicsCoverageRate,"50.0000");
 assert.equal(metric.payload.data.missingEconomicsEquivalents,"1.00000000");
 assert.equal(metric.payload.data.foreignCurrencyEconomicsRecordCount,1);
 const channelsList=await call("/api/v1/growth/channels",{token:owner.accessToken});
 const campaignsList=await call("/api/v1/growth/campaigns",{token:owner.accessToken});
 const spendList=await call("/api/v1/growth/spend",{token:owner.accessToken});
 const acquisitionList=await call("/api/v1/growth/acquisitions",{token:owner.accessToken});
 const economicsList=await call("/api/v1/growth/economics",{token:owner.accessToken});
 assert.equal(channelsList.status,200);assert.equal(channelsList.payload.data.items.length,1);
 assert.equal(campaignsList.status,200);assert.equal(campaignsList.payload.data.items.length,1);
 assert.equal(spendList.status,200);assert.equal(spendList.payload.data.items.length,1);
 assert.equal(acquisitionList.status,200);assert.equal(acquisitionList.payload.data.items.length,4);
 assert.equal(economicsList.status,200);assert.equal(economicsList.payload.data.items.length,3);
 const other=await call("/api/v1/auth/register",{method:"POST",body:{organisationName:"Other",email:"other-"+randomUUID()+"@example.test",password:"Test-password-2026-strong"}});
 assert.equal(other.status,201);
 const hidden=await call("/api/v1/growth/metrics/runs/"+metric.payload.data.id,{token:other.payload.data.accessToken});
 assert.equal(hidden.status,404);
 const otherCampaigns=await call("/api/v1/growth/campaigns",{token:other.payload.data.accessToken});
 assert.equal(otherCampaigns.status,200);assert.equal(otherCampaigns.payload.data.items.length,0);
 const otherSpend=await call("/api/v1/growth/spend",{token:other.payload.data.accessToken});
 assert.equal(otherSpend.status,200);assert.equal(otherSpend.payload.data.items.length,0);
 const foreignChannel=await call("/api/v1/growth/campaigns",{method:"POST",token:other.payload.data.accessToken,body:{
  channelId:channel.payload.data.id,campaignCode:"cross-tenant",name:"Cross Tenant Attempt"
 }});
 assert.equal(foreignChannel.status,404);
 const secondChannel=await call("/api/v1/growth/channels",{method:"POST",token:other.payload.data.accessToken,body:{channelCode:"paid-search",name:"Paid Search"}});
 assert.equal(secondChannel.status,201);
 const secondCampaign=await call("/api/v1/growth/campaigns",{method:"POST",token:other.payload.data.accessToken,body:{
  channelId:secondChannel.payload.data.id,campaignCode:"winter-cohort",name:"Winter Acquisition"
 }});
 assert.equal(secondCampaign.status,201);
 const sameOpaqueKey=await call("/api/v1/growth/acquisitions",{method:"POST",token:other.payload.data.accessToken,body:{
  pseudonymousCustomerKey:acquisitionPayloads[0].pseudonymousCustomerKey,sourceSystem:"growth-test",
  sourceRecordId:"same-customer-"+randomUUID(),acquiredAt:"2026-12-06",city:"Hyderabad",
  attributionMethod:"last_touch",attributions:[{campaignId:secondCampaign.payload.data.id,weight:"1.00000000"}]
 }});
 assert.equal(sameOpaqueKey.status,201,JSON.stringify(sameOpaqueKey.payload));
 const otherCustomerHash=await withTenant(other.payload.data.tenant.id,client=>client.query(
  "SELECT customer_key_hash FROM customer_acquisitions WHERE tenant_id=$1 AND id=$2",
  [other.payload.data.tenant.id,sameOpaqueKey.payload.data.acquisition.id]
 ),other.payload.data.user.id);
 assert.notEqual(otherCustomerHash.rows[0].customer_key_hash,storedCustomerKey.rows[0].customer_key_hash);
 const ownerDetail=await call("/api/v1/growth/metrics/runs/"+metric.payload.data.id,{token:owner.accessToken});
 assert.equal(ownerDetail.status,200);
 const ownerRuns=await call("/api/v1/growth/metrics/runs",{token:owner.accessToken});
 assert.equal(ownerRuns.status,200);assert.equal(ownerRuns.payload.data.items.length,1);
 await assert.rejects(withTenant(owner.tenant.id,client=>client.query(
  "UPDATE growth_metric_runs SET attributed_spend=0 WHERE tenant_id=$1 AND id=$2",[owner.tenant.id,metric.payload.data.id]
 ),owner.user.id),/immutable snapshots/);
 await assert.rejects(withTenant(owner.tenant.id,client=>client.query(
  "UPDATE marketing_spend SET amount=0 WHERE tenant_id=$1 AND source_system=$2 AND source_record_id=$3",
  [owner.tenant.id,spendBody.sourceSystem,spendBody.sourceRecordId]
 ),owner.user.id),/GrowthPayback source records are append-only/);
 await assert.rejects(withTenant(owner.tenant.id,client=>client.query(
  "UPDATE customer_acquisitions SET city='Mutated' WHERE tenant_id=$1 AND source_record_id=$2",
  [owner.tenant.id,acquisitionPayloads[0].sourceRecordId]
 ),owner.user.id),/GrowthPayback source records are append-only/);
 await assert.rejects(withTenant(owner.tenant.id,client=>client.query(
  "UPDATE customer_monthly_economics SET subscription_revenue=0 WHERE tenant_id=$1 AND source_record_id=$2",
  [owner.tenant.id,economicsBodies[0].sourceRecordId]
 ),owner.user.id),/GrowthPayback source records are append-only/);
 await assert.rejects(withTenant(owner.tenant.id,client=>client.query(
  "DELETE FROM acquisition_attributions WHERE tenant_id=$1 AND acquisition_id=$2",
  [owner.tenant.id,acquisitions[0].id]
 ),owner.user.id),/GrowthPayback source records are append-only/);
});
