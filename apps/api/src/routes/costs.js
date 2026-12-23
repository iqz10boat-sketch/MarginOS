import {Router} from "express";
import {z} from "zod";
import {withTenant} from "../db/pool.js";
import {authenticate} from "../middleware/auth.js";
import {requirePermission} from "../middleware/permissions.js";
import {asyncRoute,ok,pagination} from "../lib/http.js";
import {badRequest,notFound} from "../lib/errors.js";
import {createCostActivity,createCostRecord,createCostBudget,calculateAndStoreCostMetrics} from "../services/cost-service.js";

const router=Router();
router.use(authenticate);
const activityTypes=["delivery","pickup","repair","service_visit","vehicle_trip","fulfilled_order"];
const date=z.string().date();
const currency=z.string().regex(/^[A-Z]{3}$/);
const money=z.string().regex(/^\d{1,16}(\.\d{1,2})?$/);
const activitySchema=z.object({
  sourceSystem:z.string().trim().min(1).max(80),
  sourceRecordId:z.string().trim().min(1).max(160),
  activityType:z.enum(activityTypes),
  status:z.enum(["completed","failed","cancelled","in_progress"]),
  activityTimestamp:z.string().datetime({offset:true}),
  completedAt:z.string().datetime({offset:true}).optional().nullable(),
  city:z.string().trim().max(120).optional().nullable(),
  warehouse:z.string().trim().max(120).optional().nullable(),
  vendorId:z.string().uuid().optional().nullable(),
  productCategory:z.string().trim().max(120).optional().nullable()
}).strict();
const recordSchema=z.object({
  sourceSystem:z.string().trim().min(1).max(80),
  sourceRecordId:z.string().trim().min(1).max(160),
  occurredOn:date,
  category:z.string().trim().min(1).max(100),
  description:z.string().trim().max(240).optional().nullable(),
  amount:money,
  currency,
  costScope:z.enum(["direct","shared"]),
  activityType:z.enum(activityTypes),
  activityId:z.string().uuid().optional().nullable(),
  allocationBasis:z.enum(["completed_activities"]).optional().nullable(),
  city:z.string().trim().max(120).optional().nullable(),
  warehouse:z.string().trim().max(120).optional().nullable(),
  vendorId:z.string().uuid().optional().nullable()
}).strict();
const budgetSchema=z.object({
  city:z.string().trim().max(120).optional().nullable(),
  activityType:z.enum(activityTypes),
  periodStart:date,
  periodEnd:date,
  currency,
  plannedAmount:money
}).strict();
const metricSchema=z.object({
  city:z.string().trim().max(120).optional().nullable(),
  activityType:z.enum(activityTypes),
  periodStart:date,
  periodEnd:date,
  currency
}).strict();
function uuid(value,label){const parsed=z.string().uuid().safeParse(value);if(!parsed.success)throw badRequest("Invalid "+label);return parsed.data;}

router.post("/activities",requirePermission("cost.write"),asyncRoute(async(req,res)=>{
  const parsed=activitySchema.safeParse(req.body);
  if(!parsed.success)throw badRequest("Activity validation failed",parsed.error.flatten());
  const result=await withTenant(req.auth.tenantId,client=>createCostActivity(client,{
    tenantId:req.auth.tenantId,actorId:req.auth.userId,requestId:req.requestId,body:parsed.data
  }),req.auth.userId);
  ok(res,result,result.duplicate?200:201);
}));
router.get("/activities",requirePermission("cost.read"),asyncRoute(async(req,res)=>{
  const {limit,offset,page}=pagination(req.query);
  const status=req.query.status??null;
  const activityType=req.query.activityType??null;
  if(status&&!["completed","failed","cancelled","in_progress"].includes(status))throw badRequest("Invalid activity status");
  if(activityType&&!activityTypes.includes(activityType))throw badRequest("Invalid activity type");
  const result=await withTenant(req.auth.tenantId,async client=>{
    const count=await client.query(
      "SELECT count(*)::int AS total FROM cost_activities WHERE ($1::text IS NULL OR status=$1) AND ($2::text IS NULL OR activity_type=$2)",
      [status,activityType]
    );
    const rows=await client.query(
      `SELECT id,source_system,source_record_id,activity_type,status,activity_timestamp,completed_at,city,warehouse,vendor_id,product_category
       FROM cost_activities WHERE ($1::text IS NULL OR status=$1) AND ($2::text IS NULL OR activity_type=$2)
       ORDER BY activity_timestamp DESC LIMIT $3 OFFSET $4`,
      [status,activityType,limit,offset]
    );
    return {items:rows.rows,total:count.rows[0].total};
  },req.auth.userId);
  ok(res,{...result,page,limit,pages:Math.ceil(result.total/limit)});
}));
router.post("/records",requirePermission("cost.write"),asyncRoute(async(req,res)=>{
  const parsed=recordSchema.safeParse(req.body);
  if(!parsed.success)throw badRequest("Cost record validation failed",parsed.error.flatten());
  const result=await withTenant(req.auth.tenantId,client=>createCostRecord(client,{
    tenantId:req.auth.tenantId,actorId:req.auth.userId,requestId:req.requestId,body:parsed.data
  }),req.auth.userId);
  ok(res,result,result.duplicate?200:201);
}));
router.get("/records",requirePermission("cost.read"),asyncRoute(async(req,res)=>{
  const {limit,offset,page}=pagination(req.query);
  const result=await withTenant(req.auth.tenantId,async client=>{
    const count=await client.query("SELECT count(*)::int AS total FROM cost_records");
    const rows=await client.query(
      `SELECT id,source_system,source_record_id,occurred_on,category,description,amount::text,currency,
              cost_scope,activity_type,activity_id,allocation_basis,city,warehouse,vendor_id,created_at
       FROM cost_records ORDER BY occurred_on DESC,created_at DESC LIMIT $1 OFFSET $2`,
      [limit,offset]
    );
    return {items:rows.rows,total:count.rows[0].total};
  },req.auth.userId);
  ok(res,{...result,page,limit,pages:Math.ceil(result.total/limit)});
}));
router.post("/budgets",requirePermission("cost.write"),asyncRoute(async(req,res)=>{
  const parsed=budgetSchema.safeParse(req.body);
  if(!parsed.success)throw badRequest("Budget validation failed",parsed.error.flatten());
  if(parsed.data.periodEnd<parsed.data.periodStart)throw badRequest("periodEnd must be on or after periodStart");
  const result=await withTenant(req.auth.tenantId,client=>createCostBudget(client,{
    tenantId:req.auth.tenantId,actorId:req.auth.userId,requestId:req.requestId,body:parsed.data
  }),req.auth.userId);
  ok(res,result,201);
}));
router.get("/budgets",requirePermission("cost.read"),asyncRoute(async(req,res)=>{
  const {limit,offset,page}=pagination(req.query);
  const result=await withTenant(req.auth.tenantId,async client=>{
    const count=await client.query("SELECT count(*)::int AS total FROM cost_budgets");
    const rows=await client.query(
      "SELECT id,city,activity_type,period_start,period_end,currency,planned_amount::text,created_at FROM cost_budgets ORDER BY period_start DESC LIMIT $1 OFFSET $2",
      [limit,offset]
    );
    return {items:rows.rows,total:count.rows[0].total};
  },req.auth.userId);
  ok(res,{...result,page,limit,pages:Math.ceil(result.total/limit)});
}));
router.post("/metrics/calculate",requirePermission("cost.write"),asyncRoute(async(req,res)=>{
  const parsed=metricSchema.safeParse(req.body);
  if(!parsed.success)throw badRequest("Metric request validation failed",parsed.error.flatten());
  if(parsed.data.periodEnd<parsed.data.periodStart)throw badRequest("periodEnd must be on or after periodStart");
  const result=await withTenant(req.auth.tenantId,client=>calculateAndStoreCostMetrics(client,{
    tenantId:req.auth.tenantId,actorId:req.auth.userId,requestId:req.requestId,body:parsed.data
  }),req.auth.userId);
  ok(res,result,201);
}));
router.get("/metrics/runs",requirePermission("cost.read"),asyncRoute(async(req,res)=>{
  const {limit,offset,page}=pagination(req.query);
  const result=await withTenant(req.auth.tenantId,async client=>{
    const count=await client.query("SELECT count(*)::int AS total FROM cost_metric_runs");
    const rows=await client.query(
      `SELECT id,city,activity_type,period_start,period_end,currency,direct_cost::text,shared_cost::text,
              total_attributable_cost::text,completed_activity_count,cost_per_completed_activity::text,
              planned_cost::text,cost_variance::text,foreign_currency_record_count,formula_version,created_at
       FROM cost_metric_runs ORDER BY created_at DESC LIMIT $1 OFFSET $2`,
      [limit,offset]
    );
    return {items:rows.rows,total:count.rows[0].total};
  },req.auth.userId);
  ok(res,{...result,page,limit,pages:Math.ceil(result.total/limit)});
}));
router.get("/metrics/runs/:runId",requirePermission("cost.read"),asyncRoute(async(req,res)=>{
  const runId=uuid(req.params.runId,"metric run ID");
  const result=await withTenant(req.auth.tenantId,async client=>{
    const found=await client.query("SELECT * FROM cost_metric_runs WHERE tenant_id=$1 AND id=$2",[req.auth.tenantId,runId]);
    return found.rows[0]??null;
  },req.auth.userId);
  if(!result)throw notFound("Cost metric run not found");
  ok(res,result);
}));
export default router;
