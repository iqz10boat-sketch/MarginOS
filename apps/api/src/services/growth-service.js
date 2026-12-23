import {createHash,createHmac} from "node:crypto";
import {env} from "../config/env.js";
import Decimal from "decimal.js";
import {writeAudit} from "../lib/audit.js";
import {badRequest,conflict,notFound} from "../lib/errors.js";
import {calculateGrowthMetrics} from "./growth-engine.js";

const methods=["first_touch","last_touch","linear","manual"];
const sha256=value=>createHash("sha256").update(value).digest("hex");
const customerKeyHash=(tenantId,value)=>createHmac("sha256",env.CUSTOMER_KEY_HASH_SECRET||env.JWT_ACCESS_SECRET).update(tenantId+":customer-key:"+value).digest("hex");
function canonical(value) {
  if(Array.isArray(value))return value.map(canonical);
  if(value&&typeof value==="object")return Object.fromEntries(Object.keys(value).sort().map(key=>[key,canonical(value[key])]));
  return value;
}
function payloadHash(value){return sha256(JSON.stringify(canonical(value)));}
function validateAmount(value,label) {
  if(typeof value!=="string")throw badRequest(label+" must be a decimal string");
  let parsed;try{parsed=new Decimal(value);}catch{throw badRequest(label+" must be a valid decimal");}
  if(!parsed.isFinite()||parsed.lt(0)||parsed.decimalPlaces()>2)throw badRequest(label+" must be finite, non-negative and use at most two decimal places");
}
function validateCurrency(value) {
  if(typeof value!=="string"||! /^[A-Z]{3}$/.test(value))throw badRequest("Currency must be a three-letter uppercase code");
}
function validateAttributions(method,items) {
  if(!methods.includes(method))throw badRequest("Unsupported attribution method");
  if(!Array.isArray(items)||items.length<1||items.length>20)throw badRequest("Provide between one and twenty campaign attributions");
  const seen=new Set();let total=new Decimal(0);
  for(const item of items) {
    if(seen.has(item.campaignId))throw badRequest("A campaign can appear only once per acquisition");
    seen.add(item.campaignId);
    let weight;try{weight=new Decimal(item.weight);}catch{throw badRequest("Attribution weight must be a decimal string");}
    if(!weight.isFinite()||weight.lte(0)||weight.gt(1)||weight.decimalPlaces()>8)throw badRequest("Attribution weights must be positive, at most one and use up to eight decimals");
    total=total.plus(weight);
  }
  if(!total.eq(1))throw badRequest("Attribution weights must total exactly 1.00000000");
  if((method==="first_touch"||method==="last_touch")&&(items.length!==1||!new Decimal(items[0].weight).eq(1)))throw badRequest(method+" requires exactly one campaign with weight 1");
  if(method==="linear") {
    const expected=new Decimal(1).div(items.length);
    if(items.some(item=>new Decimal(item.weight).minus(expected).abs().gt("0.00000001")))throw badRequest("Linear weights must be equal within eight-decimal precision");
  }
}
async function sourceReplay(client,{tenantId,sourceSystem,sourceRecordId,hashValue,table}) {
  const existing=await client.query(
    `SELECT * FROM ${table} WHERE tenant_id=$1 AND source_system=$2 AND source_record_id=$3 FOR UPDATE`,
    [tenantId,sourceSystem,sourceRecordId]
  );
  if(!existing.rowCount)throw conflict("Source record conflict; retry with the same source ID");
  if(existing.rows[0].payload_hash!==hashValue)throw conflict("Source record ID was reused with a different payload");
  return existing.rows[0];
}

export async function createChannel(client,{tenantId,actorId,requestId,body}) {
  const result=await client.query(
    "INSERT INTO marketing_channels(tenant_id,channel_code,name,created_by) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING RETURNING *",
    [tenantId,body.channelCode,body.name,actorId]
  );
  if(!result.rowCount)throw conflict("Marketing channel code already exists");
  await writeAudit(client,{tenantId,actorId,action:"marketing_channel.created",resourceType:"marketing_channel",resourceId:result.rows[0].id,requestId});
  return result.rows[0];
}

export async function createCampaign(client,{tenantId,actorId,requestId,body}) {
  const channel=await client.query("SELECT id FROM marketing_channels WHERE tenant_id=$1 AND id=$2 AND status='active'",[tenantId,body.channelId]);
  if(!channel.rowCount)throw notFound("Active marketing channel not found in this tenant");
  const result=await client.query(
    "INSERT INTO marketing_campaigns(tenant_id,channel_id,campaign_code,name,created_by) VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING RETURNING *",
    [tenantId,body.channelId,body.campaignCode,body.name,actorId]
  );
  if(!result.rowCount)throw conflict("Campaign code already exists in this tenant");
  await writeAudit(client,{tenantId,actorId,action:"marketing_campaign.created",resourceType:"marketing_campaign",resourceId:result.rows[0].id,requestId});
  return result.rows[0];
}

export async function createSpend(client,{tenantId,actorId,requestId,body}) {
  validateAmount(body.amount,"amount");validateCurrency(body.currency);
  const campaign=await client.query("SELECT id FROM marketing_campaigns WHERE tenant_id=$1 AND id=$2",[tenantId,body.campaignId]);
  if(!campaign.rowCount)throw notFound("Campaign not found in this tenant");
  const hashValue=payloadHash(body);
  const inserted=await client.query(
    `INSERT INTO marketing_spend(tenant_id,campaign_id,source_system,source_record_id,payload_hash,occurred_on,amount,currency,city,created_by)
     VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) ON CONFLICT DO NOTHING RETURNING *`,
    [tenantId,body.campaignId,body.sourceSystem,body.sourceRecordId,hashValue,body.occurredOn,body.amount,body.currency,body.city??null,actorId]
  );
  let record=inserted.rows[0],duplicate=false;
  if(!record){record=await sourceReplay(client,{tenantId,sourceSystem:body.sourceSystem,sourceRecordId:body.sourceRecordId,hashValue,table:"marketing_spend"});duplicate=true;}
  else await writeAudit(client,{tenantId,actorId,action:"marketing_spend.ingested",resourceType:"marketing_spend",resourceId:record.id,requestId});
  return {record,duplicate};
}

export async function createAcquisition(client,{tenantId,actorId,requestId,body}) {
  validateAttributions(body.attributionMethod,body.attributions);
  const campaignIds=body.attributions.map(item=>item.campaignId);
  const campaigns=await client.query("SELECT id FROM marketing_campaigns WHERE tenant_id=$1 AND id=ANY($2::uuid[])",[tenantId,campaignIds]);
  if(campaigns.rowCount!==campaignIds.length)throw notFound("One or more attributed campaigns are not in this tenant");
  const customerHash=customerKeyHash(tenantId,body.pseudonymousCustomerKey);
  const hashValue=payloadHash({...body,pseudonymousCustomerKey:customerHash});
  const inserted=await client.query(
    `INSERT INTO customer_acquisitions(tenant_id,customer_key_hash,source_system,source_record_id,payload_hash,acquired_at,city,product_category,attribution_method,created_by)
     VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) ON CONFLICT DO NOTHING RETURNING *`,
    [tenantId,customerKeyHash(tenantId,body.pseudonymousCustomerKey),body.sourceSystem,body.sourceRecordId,hashValue,body.acquiredAt,body.city??null,body.productCategory??null,body.attributionMethod,actorId]
  );
  let acquisition=inserted.rows[0],duplicate=false;
  if(!acquisition){acquisition=await sourceReplay(client,{tenantId,sourceSystem:body.sourceSystem,sourceRecordId:body.sourceRecordId,hashValue,table:"customer_acquisitions"});duplicate=true;}
  else {
    for(const item of body.attributions)await client.query(
      "INSERT INTO acquisition_attributions(tenant_id,acquisition_id,campaign_id,attribution_method,attribution_weight) VALUES($1,$2,$3,$4,$5)",
      [tenantId,acquisition.id,item.campaignId,body.attributionMethod,item.weight]
    );
    await writeAudit(client,{tenantId,actorId,action:"customer_acquisition.created",resourceType:"customer_acquisition",resourceId:acquisition.id,requestId,metadata:{attributionMethod:body.attributionMethod,campaignCount:body.attributions.length}});
  }
  return {acquisition:{id:acquisition.id,acquired_at:acquisition.acquired_at,city:acquisition.city,product_category:acquisition.product_category,attribution_method:acquisition.attribution_method},duplicate};
}

export async function createEconomics(client,{tenantId,actorId,requestId,body}) {
  validateAmount(body.subscriptionRevenue,"subscriptionRevenue");validateAmount(body.variableCosts,"variableCosts");validateCurrency(body.currency);
  const acquisition=await client.query("SELECT id FROM customer_acquisitions WHERE tenant_id=$1 AND id=$2",[tenantId,body.acquisitionId]);
  if(!acquisition.rowCount)throw notFound("Acquisition not found in this tenant");
  const hashValue=payloadHash(body);
  const inserted=await client.query(
    `INSERT INTO customer_monthly_economics(tenant_id,acquisition_id,source_system,source_record_id,payload_hash,month_start,subscription_revenue,variable_costs,currency,status,created_by)
     VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) ON CONFLICT DO NOTHING RETURNING *`,
    [tenantId,body.acquisitionId,body.sourceSystem,body.sourceRecordId,hashValue,body.monthStart,body.subscriptionRevenue,body.variableCosts,body.currency,body.status,actorId]
  );
  let record=inserted.rows[0],duplicate=false;
  if(!record){record=await sourceReplay(client,{tenantId,sourceSystem:body.sourceSystem,sourceRecordId:body.sourceRecordId,hashValue,table:"customer_monthly_economics"});duplicate=true;}
  else await writeAudit(client,{tenantId,actorId,action:"customer_economics.ingested",resourceType:"customer_monthly_economics",resourceId:record.id,requestId});
  return {record,duplicate};
}

export async function calculateCampaignMetrics(client,{tenantId,actorId,requestId,body}) {
  validateCurrency(body.currency);
  if(body.acquisitionPeriodEnd<body.acquisitionPeriodStart)throw badRequest("Acquisition period end must be on or after start");
  const campaign=await client.query("SELECT id,name FROM marketing_campaigns WHERE tenant_id=$1 AND id=$2",[tenantId,body.campaignId]);
  if(!campaign.rowCount)throw notFound("Campaign not found in this tenant");
  const spend=await client.query(
    `SELECT id,amount::text,currency,occurred_on,city FROM marketing_spend
     WHERE tenant_id=$1 AND campaign_id=$2 AND occurred_on BETWEEN $3 AND $4 AND ($5::text IS NULL OR city=$5)
     ORDER BY occurred_on,id`,
    [tenantId,body.campaignId,body.acquisitionPeriodStart,body.acquisitionPeriodEnd,body.city??null]
  );
  const acquisitions=await client.query(
    `SELECT a.id AS acquisition_id,aa.attribution_weight::text,aa.attribution_method
     FROM customer_acquisitions a JOIN acquisition_attributions aa ON aa.tenant_id=a.tenant_id AND aa.acquisition_id=a.id
     WHERE a.tenant_id=$1 AND aa.campaign_id=$2 AND a.acquired_at BETWEEN $3 AND $4 AND ($5::text IS NULL OR a.city=$5)
     ORDER BY a.acquired_at,a.id`,
    [tenantId,body.campaignId,body.acquisitionPeriodStart,body.acquisitionPeriodEnd,body.city??null]
  );
  const economics=await client.query(
    `SELECT a.id AS acquisition_id,aa.attribution_weight::text,aa.attribution_method,
            e.id AS economics_id,e.currency,e.status,e.subscription_revenue::text,e.variable_costs::text
     FROM customer_acquisitions a JOIN acquisition_attributions aa ON aa.tenant_id=a.tenant_id AND aa.acquisition_id=a.id
     LEFT JOIN customer_monthly_economics e ON e.tenant_id=a.tenant_id AND e.acquisition_id=a.id AND e.month_start=$3
     WHERE a.tenant_id=$1 AND aa.campaign_id=$2 AND a.acquired_at BETWEEN $4 AND $5 AND ($6::text IS NULL OR a.city=$6)
     ORDER BY a.acquired_at,a.id`,
    [tenantId,body.campaignId,body.contributionMonth,body.acquisitionPeriodStart,body.acquisitionPeriodEnd,body.city??null]
  );
  const methods=[...new Set(acquisitions.rows.map(row=>row.attribution_method))];
  const attributionMethod=methods.length===0?"not_available":methods.length===1?methods[0]:"mixed";
  const metric=calculateGrowthMetrics({spendRecords:spend.rows,acquisitionRows:acquisitions.rows,economicsRows:economics.rows,
    campaignId:body.campaignId,acquisitionPeriodStart:body.acquisitionPeriodStart,acquisitionPeriodEnd:body.acquisitionPeriodEnd,
    contributionMonth:body.contributionMonth,currency:body.currency,attributionMethod});
  const saved=await client.query(
    `INSERT INTO growth_metric_runs
      (tenant_id,campaign_id,acquisition_period_start,acquisition_period_end,contribution_month,currency,attribution_method,
       attributed_spend,foreign_currency_spend_records,acquired_customer_equivalents,customer_acquisition_cost,
       active_customer_equivalents,cancelled_customer_equivalents,missing_economics_equivalents,
       foreign_currency_economics_records,weighted_monthly_contribution,weighted_active_contribution,
       monthly_contribution_per_active_customer,cac_payback_months,recorded_retention_rate,
       monthly_economics_coverage_rate,formula_version,source_lineage,calculated_by)
     VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23::jsonb,$24)
     RETURNING id,created_at`,
    [tenantId,body.campaignId,body.acquisitionPeriodStart,body.acquisitionPeriodEnd,body.contributionMonth,body.currency,attributionMethod,
     metric.attributedSpend,metric.foreignCurrencySpendRecordCount,metric.acquiredCustomerEquivalents,metric.customerAcquisitionCost,
     metric.activeCustomerEquivalents,metric.cancelledCustomerEquivalents,metric.missingEconomicsEquivalents,
     metric.foreignCurrencyEconomicsRecordCount,metric.weightedMonthlyContribution,metric.weightedActiveContribution,
     metric.monthlyContributionPerActiveCustomer,metric.cacPaybackMonths,metric.recordedRetentionRate,
     metric.monthlyEconomicsCoverageRate,metric.formulaVersion,JSON.stringify(metric.sourceLineage),actorId]
  );
  await writeAudit(client,{tenantId,actorId,action:"growth_metric.calculated",resourceType:"growth_metric_run",resourceId:saved.rows[0].id,requestId,metadata:{campaignId:body.campaignId,formulaVersion:metric.formulaVersion}});
  return {...metric,id:saved.rows[0].id,createdAt:saved.rows[0].created_at,campaignName:campaign.rows[0].name};
}
