import {createHash} from "node:crypto";
import Decimal from "decimal.js";
import {writeAudit} from "../lib/audit.js";
import {badRequest,conflict,notFound} from "../lib/errors.js";
import {calculateCostMetrics} from "./cost-engine.js";

const activityTypes=["delivery","pickup","repair","service_visit","vehicle_trip","fulfilled_order"];
const sha256=value=>createHash("sha256").update(value).digest("hex");
function canonicalize(value) {
  if(Array.isArray(value))return value.map(canonicalize);
  if(value&&typeof value==="object")return Object.fromEntries(Object.keys(value).sort().map(key=>[key,canonicalize(value[key])]));
  return value;
}
function payloadHash(value){return sha256(JSON.stringify(canonicalize(value)));}
function validateAmount(value,label) {
  if(typeof value!=="string")throw badRequest(label+" must be supplied as a decimal string");
  let amount;
  try{amount=new Decimal(value);}catch{throw badRequest(label+" must be a valid decimal string");}
  if(!amount.isFinite()||amount.lt(0)||amount.decimalPlaces()>2)throw badRequest(label+" must be finite, non-negative and use at most two decimal places");
  return amount;
}
function validateCurrency(value) {
  if(typeof value!=="string"||! /^[A-Z]{3}$/.test(value))throw badRequest("Currency must be a three-letter uppercase code");
}
async function replayOrConflict(client,{tenantId,sourceSystem,sourceRecordId,hash,table}) {
  const existing=await client.query(
    `SELECT * FROM ${table} WHERE tenant_id=$1 AND source_system=$2 AND source_record_id=$3 FOR UPDATE`,
    [tenantId,sourceSystem,sourceRecordId]
  );
  if(!existing.rowCount)throw conflict("Source record conflict; retry using the same source identifier");
  if(existing.rows[0].payload_hash!==hash)throw conflict("Source record identifier was reused with a different payload");
  return existing.rows[0];
}

export async function createCostActivity(client,{tenantId,actorId,requestId,body}) {
  if(!activityTypes.includes(body.activityType))throw badRequest("Unsupported activity type");
  if(body.status==="completed"&&!body.completedAt)throw badRequest("completedAt is required when status is completed");
  if(body.status!=="completed"&&body.completedAt)throw badRequest("completedAt must be empty unless status is completed");
  if(body.vendorId) {
    const vendor=await client.query("SELECT id FROM vendors WHERE tenant_id=$1 AND id=$2",[tenantId,body.vendorId]);
    if(!vendor.rowCount)throw notFound("Vendor not found in this tenant");
  }
  const hash=payloadHash(body);
  const inserted=await client.query(
    `INSERT INTO cost_activities
      (tenant_id,source_system,source_record_id,payload_hash,activity_type,status,activity_timestamp,
       completed_at,city,warehouse,vendor_id,product_category,created_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
     ON CONFLICT (tenant_id,source_system,source_record_id) DO NOTHING
     RETURNING id,source_system,source_record_id,activity_type,status,activity_timestamp,completed_at,
       city,warehouse,vendor_id,product_category,created_at`,
    [tenantId,body.sourceSystem,body.sourceRecordId,hash,body.activityType,body.status,body.activityTimestamp,
      body.completedAt??null,body.city??null,body.warehouse??null,body.vendorId??null,body.productCategory??null,actorId]
  );
  let activity=inserted.rows[0],duplicate=false;
  if(!activity){activity=await replayOrConflict(client,{tenantId,sourceSystem:body.sourceSystem,sourceRecordId:body.sourceRecordId,hash,table:"cost_activities"});duplicate=true;}
  else await writeAudit(client,{tenantId,actorId,action:"cost_activity.created",resourceType:"cost_activity",resourceId:activity.id,requestId,metadata:{activityType:body.activityType,status:body.status}});
  return {activity,duplicate};
}

export async function createCostRecord(client,{tenantId,actorId,requestId,body}) {
  validateAmount(body.amount,"amount");
  validateCurrency(body.currency);
  if(!activityTypes.includes(body.activityType))throw badRequest("Unsupported activity type");
  if(body.costScope==="direct"&&!body.activityId)throw badRequest("Direct cost records must reference an activity");
  if(body.costScope==="shared"&&(body.activityId||body.allocationBasis!=="completed_activities")) {
    throw badRequest("Shared cost records require completed_activities allocation and no activity ID");
  }
  if(body.costScope==="direct"&&body.allocationBasis)throw badRequest("Direct cost records do not use an allocation basis");

  let city=body.city??null,warehouse=body.warehouse??null,vendorId=body.vendorId??null;
  if(body.costScope==="direct") {
    const activity=await client.query(
      "SELECT id,activity_type,city,warehouse,vendor_id FROM cost_activities WHERE tenant_id=$1 AND id=$2",
      [tenantId,body.activityId]
    );
    if(!activity.rowCount)throw notFound("Linked activity not found in this tenant");
    const linked=activity.rows[0];
    if(linked.activity_type!==body.activityType)throw badRequest("Direct cost activity type must match the linked activity");
    if(city&&linked.city&&city!==linked.city)throw badRequest("Direct cost city must match the linked activity");
    if(warehouse&&linked.warehouse&&warehouse!==linked.warehouse)throw badRequest("Direct cost warehouse must match the linked activity");
    if(vendorId&&linked.vendor_id&&vendorId!==linked.vendor_id)throw badRequest("Direct cost vendor must match the linked activity");
    city=city??linked.city;
    warehouse=warehouse??linked.warehouse;
    vendorId=vendorId??linked.vendor_id;
  } else if(vendorId) {
    const vendor=await client.query("SELECT id FROM vendors WHERE tenant_id=$1 AND id=$2",[tenantId,vendorId]);
    if(!vendor.rowCount)throw notFound("Vendor not found in this tenant");
  }

  const normalized={...body,city,warehouse,vendorId};
  const hash=payloadHash(normalized);
  const inserted=await client.query(
    `INSERT INTO cost_records
      (tenant_id,source_system,source_record_id,payload_hash,occurred_on,category,description,amount,currency,
       cost_scope,activity_type,activity_id,allocation_basis,city,warehouse,vendor_id,created_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)
     ON CONFLICT (tenant_id,source_system,source_record_id) DO NOTHING
     RETURNING id,source_system,source_record_id,occurred_on,category,description,amount::text,currency,
       cost_scope,activity_type,activity_id,allocation_basis,city,warehouse,vendor_id,created_at`,
    [tenantId,body.sourceSystem,body.sourceRecordId,hash,body.occurredOn,body.category,body.description??null,
      body.amount,body.currency,body.costScope,body.activityType,body.activityId??null,body.allocationBasis??null,
      city,warehouse,vendorId,actorId]
  );
  let record=inserted.rows[0],duplicate=false;
  if(!record){record=await replayOrConflict(client,{tenantId,sourceSystem:body.sourceSystem,sourceRecordId:body.sourceRecordId,hash,table:"cost_records"});duplicate=true;}
  else await writeAudit(client,{tenantId,actorId,action:"cost_record.created",resourceType:"cost_record",resourceId:record.id,requestId,metadata:{category:body.category,costScope:body.costScope,currency:body.currency}});
  return {record,duplicate};
}

export async function createCostBudget(client,{tenantId,actorId,requestId,body}) {
  validateAmount(body.plannedAmount,"plannedAmount");
  validateCurrency(body.currency);
  if(!activityTypes.includes(body.activityType))throw badRequest("Unsupported activity type");
  if(body.periodEnd<body.periodStart)throw badRequest("periodEnd must be on or after periodStart");
  const existing=await client.query(
    `SELECT id FROM cost_budgets WHERE tenant_id=$1 AND city IS NOT DISTINCT FROM $2
     AND activity_type=$3 AND period_start=$4 AND period_end=$5 AND currency=$6`,
    [tenantId,body.city??null,body.activityType,body.periodStart,body.periodEnd,body.currency]
  );
  if(existing.rowCount)throw conflict("A budget already exists for this city, activity, period and currency");
  const result=await client.query(
    `INSERT INTO cost_budgets(tenant_id,city,activity_type,period_start,period_end,currency,planned_amount,created_by)
     VALUES($1,$2,$3,$4,$5,$6,$7,$8)
     ON CONFLICT DO NOTHING
     RETURNING id,city,activity_type,period_start,period_end,currency,planned_amount::text,created_at`,
    [tenantId,body.city??null,body.activityType,body.periodStart,body.periodEnd,body.currency,body.plannedAmount,actorId]
  );
  if(!result.rowCount)throw conflict("A budget already exists for this city, activity, period and currency");
  await writeAudit(client,{tenantId,actorId,action:"cost_budget.created",resourceType:"cost_budget",resourceId:result.rows[0].id,requestId,metadata:{activityType:body.activityType,currency:body.currency}});
  return result.rows[0];
}

export async function calculateAndStoreCostMetrics(client,{tenantId,actorId,requestId,body}) {
  validateCurrency(body.currency);
  if(!activityTypes.includes(body.activityType))throw badRequest("Unsupported activity type");
  if(body.periodEnd<body.periodStart)throw badRequest("periodEnd must be on or after periodStart");

  const records=await client.query(
    `SELECT id,occurred_on,category,amount::text,currency,cost_scope,activity_type,activity_id,city,vendor_id
     FROM cost_records
     WHERE tenant_id=$1 AND occurred_on BETWEEN $2 AND $3 AND activity_type=$4
       AND ($5::text IS NULL OR city=$5)
     ORDER BY occurred_on,id`,
    [tenantId,body.periodStart,body.periodEnd,body.activityType,body.city??null]
  );
  const activities=await client.query(
    `SELECT id,activity_type,status,activity_timestamp,completed_at,city,vendor_id
     FROM cost_activities
     WHERE tenant_id=$1 AND activity_type=$2
       AND ((status='completed' AND completed_at >= $3::date::timestamp AND completed_at < ($4::date + interval '1 day'))
         OR (status<>'completed' AND activity_timestamp >= $3::date::timestamp AND activity_timestamp < ($4::date + interval '1 day')))
       AND ($5::text IS NULL OR city=$5)
     ORDER BY COALESCE(completed_at,activity_timestamp),id`,
    [tenantId,body.activityType,body.periodStart,body.periodEnd,body.city??null]
  );
  const budget=await client.query(
    `SELECT id,planned_amount::text,currency FROM cost_budgets
     WHERE tenant_id=$1 AND city IS NOT DISTINCT FROM $2 AND activity_type=$3
       AND period_start=$4 AND period_end=$5 AND currency=$6 LIMIT 1`,
    [tenantId,body.city??null,body.activityType,body.periodStart,body.periodEnd,body.currency]
  );
  const metric=calculateCostMetrics({
    records:records.rows,activities:activities.rows,budget:budget.rows[0]??null,
    currency:body.currency,periodStart:body.periodStart,periodEnd:body.periodEnd,
    activityType:body.activityType,city:body.city??null
  });
  const saved=await client.query(
    `INSERT INTO cost_metric_runs
      (tenant_id,city,activity_type,period_start,period_end,currency,direct_cost,shared_cost,
       total_attributable_cost,completed_activity_count,cost_per_completed_activity,
       planned_cost,cost_variance,foreign_currency_record_count,formula_version,source_lineage,calculated_by)
     VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16::jsonb,$17)
     RETURNING id,created_at`,
    [tenantId,body.city??null,body.activityType,body.periodStart,body.periodEnd,body.currency,
      metric.directCost,metric.sharedCost,metric.totalAttributableCost,metric.completedActivityCount,
      metric.costPerCompletedActivity,metric.plannedCost,metric.costVariance,metric.foreignCurrencyRecordCount,
      metric.formulaVersion,JSON.stringify(metric.sourceLineage),actorId]
  );
  await writeAudit(client,{tenantId,actorId,action:"cost_metric.calculated",resourceType:"cost_metric_run",resourceId:saved.rows[0].id,requestId,metadata:{activityType:body.activityType,periodStart:body.periodStart,periodEnd:body.periodEnd,completedActivityCount:metric.completedActivityCount}});
  return {...metric,id:saved.rows[0].id,createdAt:saved.rows[0].created_at};
}
