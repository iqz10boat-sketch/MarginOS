import {Router} from "express";
import {z} from "zod";
import {withTenant} from "../db/pool.js";
import {authenticate} from "../middleware/auth.js";
import {requirePermission} from "../middleware/permissions.js";
import {asyncRoute,ok,pagination} from "../lib/http.js";
import {badRequest,notFound} from "../lib/errors.js";
import {createChannel,createCampaign,createSpend,createAcquisition,createEconomics,calculateCampaignMetrics} from "../services/growth-service.js";
const router=Router();router.use(authenticate);
const date=z.string().date(),month=z.string().regex(/^\d{4}-(0[1-9]|1[0-2])-01$/),currency=z.string().regex(/^[A-Z]{3}$/),money=z.string().regex(/^\d{1,16}(\.\d{1,2})?$/);
const pseudonymousKey=z.string().trim().min(8).max(256).refine(value=>! /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value),"Use an opaque pseudonymous key, not an email address");
const channelSchema=z.object({channelCode:z.string().trim().min(1).max(80),name:z.string().trim().min(2).max(160)}).strict();
const campaignSchema=z.object({channelId:z.string().uuid(),campaignCode:z.string().trim().min(1).max(100),name:z.string().trim().min(2).max(180)}).strict();
const spendSchema=z.object({campaignId:z.string().uuid(),sourceSystem:z.string().trim().min(1).max(80),sourceRecordId:z.string().trim().min(1).max(160),occurredOn:date,amount:money,currency,city:z.string().trim().max(120).optional().nullable()}).strict();
const acquisitionSchema=z.object({
 pseudonymousCustomerKey:pseudonymousKey,sourceSystem:z.string().trim().min(1).max(80),sourceRecordId:z.string().trim().min(1).max(160),
 acquiredAt:date,city:z.string().trim().max(120).optional().nullable(),productCategory:z.string().trim().max(120).optional().nullable(),
 attributionMethod:z.enum(["first_touch","last_touch","linear","manual"]),
 attributions:z.array(z.object({campaignId:z.string().uuid(),weight:z.string().regex(/^(0?\.\d{1,8}|1(\.0{1,8})?)$/)}).strict()).min(1).max(20)
}).strict();
const economicsSchema=z.object({
 acquisitionId:z.string().uuid(),sourceSystem:z.string().trim().min(1).max(80),sourceRecordId:z.string().trim().min(1).max(160),
 monthStart:month,subscriptionRevenue:money,variableCosts:money,currency,status:z.enum(["active","cancelled"])
}).strict();
const metricSchema=z.object({
 campaignId:z.string().uuid(),acquisitionPeriodStart:date,acquisitionPeriodEnd:date,contributionMonth:month,
 currency,city:z.string().trim().max(120).optional().nullable()
}).strict();

router.get("/channels",requirePermission("growth.read"),asyncRoute(async(req,res)=>{
 const {limit,offset,page}=pagination(req.query);
 const result=await withTenant(req.auth.tenantId,async c=>{
  const count=await c.query("SELECT count(*)::int AS total FROM marketing_channels");
  const rows=await c.query("SELECT id,channel_code,name,status,created_at FROM marketing_channels ORDER BY created_at DESC LIMIT $1 OFFSET $2",[limit,offset]);
  return {items:rows.rows,total:count.rows[0].total};
 },req.auth.userId);
 ok(res,{...result,page,limit,pages:Math.ceil(result.total/limit)});
}));
router.post("/channels",requirePermission("growth.write"),asyncRoute(async(req,res)=>{
 const p=channelSchema.safeParse(req.body);if(!p.success)throw badRequest("Channel validation failed",p.error.flatten());
 const result=await withTenant(req.auth.tenantId,c=>createChannel(c,{tenantId:req.auth.tenantId,actorId:req.auth.userId,requestId:req.requestId,body:p.data}),req.auth.userId);
 ok(res,result,201);
}));
router.get("/campaigns",requirePermission("growth.read"),asyncRoute(async(req,res)=>{
 const {limit,offset,page}=pagination(req.query);
 const result=await withTenant(req.auth.tenantId,async c=>{
  const count=await c.query("SELECT count(*)::int AS total FROM marketing_campaigns");
  const rows=await c.query(
   `SELECT c.id,c.channel_id,c.campaign_code,c.name,c.status,c.created_at,ch.channel_code,ch.name AS channel_name
    FROM marketing_campaigns c JOIN marketing_channels ch ON ch.tenant_id=c.tenant_id AND ch.id=c.channel_id
    ORDER BY c.created_at DESC LIMIT $1 OFFSET $2`,[limit,offset]);
  return {items:rows.rows,total:count.rows[0].total};
 },req.auth.userId);
 ok(res,{...result,page,limit,pages:Math.ceil(result.total/limit)});
}));
router.post("/campaigns",requirePermission("growth.write"),asyncRoute(async(req,res)=>{
 const p=campaignSchema.safeParse(req.body);if(!p.success)throw badRequest("Campaign validation failed",p.error.flatten());
 const result=await withTenant(req.auth.tenantId,c=>createCampaign(c,{tenantId:req.auth.tenantId,actorId:req.auth.userId,requestId:req.requestId,body:p.data}),req.auth.userId);
 ok(res,result,201);
}));
router.get("/spend",requirePermission("growth.read"),asyncRoute(async(req,res)=>{
 const {limit,offset,page}=pagination(req.query);
 const result=await withTenant(req.auth.tenantId,async c=>{
  const count=await c.query("SELECT count(*)::int AS total FROM marketing_spend");
  const rows=await c.query(
   `SELECT s.id,s.campaign_id,c.name AS campaign_name,s.source_system,s.source_record_id,s.occurred_on,s.amount::text,s.currency,s.city,s.created_at
    FROM marketing_spend s JOIN marketing_campaigns c ON c.tenant_id=s.tenant_id AND c.id=s.campaign_id
    ORDER BY s.occurred_on DESC,s.created_at DESC LIMIT $1 OFFSET $2`,[limit,offset]);
  return {items:rows.rows,total:count.rows[0].total};
 },req.auth.userId);
 ok(res,{...result,page,limit,pages:Math.ceil(result.total/limit)});
}));
router.post("/spend",requirePermission("growth.write"),asyncRoute(async(req,res)=>{
 const p=spendSchema.safeParse(req.body);if(!p.success)throw badRequest("Spend validation failed",p.error.flatten());
 const result=await withTenant(req.auth.tenantId,c=>createSpend(c,{tenantId:req.auth.tenantId,actorId:req.auth.userId,requestId:req.requestId,body:p.data}),req.auth.userId);
 ok(res,result,result.duplicate?200:201);
}));
router.get("/acquisitions",requirePermission("growth.read"),asyncRoute(async(req,res)=>{
 const {limit,offset,page}=pagination(req.query);
 const result=await withTenant(req.auth.tenantId,async c=>{
  const count=await c.query("SELECT count(*)::int AS total FROM customer_acquisitions");
  const rows=await c.query(
   `SELECT a.id,a.acquired_at,a.city,a.product_category,a.attribution_method,a.created_at,count(aa.campaign_id)::int AS attributed_campaign_count
    FROM customer_acquisitions a LEFT JOIN acquisition_attributions aa ON aa.tenant_id=a.tenant_id AND aa.acquisition_id=a.id
    GROUP BY a.id ORDER BY a.acquired_at DESC LIMIT $1 OFFSET $2`,[limit,offset]);
  return {items:rows.rows,total:count.rows[0].total};
 },req.auth.userId);
 ok(res,{...result,page,limit,pages:Math.ceil(result.total/limit)});
}));
router.post("/acquisitions",requirePermission("growth.write"),asyncRoute(async(req,res)=>{
 const p=acquisitionSchema.safeParse(req.body);if(!p.success)throw badRequest("Acquisition validation failed",p.error.flatten());
 const result=await withTenant(req.auth.tenantId,c=>createAcquisition(c,{tenantId:req.auth.tenantId,actorId:req.auth.userId,requestId:req.requestId,body:p.data}),req.auth.userId);
 ok(res,result,result.duplicate?200:201);
}));
router.get("/economics",requirePermission("growth.read"),asyncRoute(async(req,res)=>{
 const {limit,offset,page}=pagination(req.query);
 const result=await withTenant(req.auth.tenantId,async c=>{
  const count=await c.query("SELECT count(*)::int AS total FROM customer_monthly_economics");
  const rows=await c.query("SELECT id,acquisition_id,month_start,subscription_revenue::text,variable_costs::text,currency,status,source_system,source_record_id FROM customer_monthly_economics ORDER BY month_start DESC LIMIT $1 OFFSET $2",[limit,offset]);
  return {items:rows.rows,total:count.rows[0].total};
 },req.auth.userId);
 ok(res,{...result,page,limit,pages:Math.ceil(result.total/limit)});
}));
router.post("/economics",requirePermission("growth.write"),asyncRoute(async(req,res)=>{
 const p=economicsSchema.safeParse(req.body);if(!p.success)throw badRequest("Monthly economics validation failed",p.error.flatten());
 const result=await withTenant(req.auth.tenantId,c=>createEconomics(c,{tenantId:req.auth.tenantId,actorId:req.auth.userId,requestId:req.requestId,body:p.data}),req.auth.userId);
 ok(res,result,result.duplicate?200:201);
}));
router.post("/metrics/calculate",requirePermission("growth.write"),asyncRoute(async(req,res)=>{
 const p=metricSchema.safeParse(req.body);if(!p.success)throw badRequest("Metric request validation failed",p.error.flatten());
 if(p.data.acquisitionPeriodEnd<p.data.acquisitionPeriodStart)throw badRequest("Acquisition period end must be on or after start");
 const result=await withTenant(req.auth.tenantId,c=>calculateCampaignMetrics(c,{tenantId:req.auth.tenantId,actorId:req.auth.userId,requestId:req.requestId,body:p.data}),req.auth.userId);
 ok(res,result,201);
}));
router.get("/metrics/runs",requirePermission("growth.read"),asyncRoute(async(req,res)=>{
 const {limit,offset,page}=pagination(req.query);
 const result=await withTenant(req.auth.tenantId,async c=>{
  const count=await c.query("SELECT count(*)::int AS total FROM growth_metric_runs");
  const rows=await c.query(
   `SELECT r.id,r.campaign_id,c.name AS campaign_name,r.acquisition_period_start,r.acquisition_period_end,r.contribution_month,
     r.currency,r.attribution_method,r.attributed_spend::text,r.acquired_customer_equivalents::text,
     r.customer_acquisition_cost::text,r.monthly_contribution_per_active_customer::text,r.cac_payback_months::text,
     r.recorded_retention_rate::text,r.monthly_economics_coverage_rate::text,r.created_at
    FROM growth_metric_runs r JOIN marketing_campaigns c ON c.tenant_id=r.tenant_id AND c.id=r.campaign_id
    ORDER BY r.created_at DESC LIMIT $1 OFFSET $2`,[limit,offset]);
  return {items:rows.rows,total:count.rows[0].total};
 },req.auth.userId);
 ok(res,{...result,page,limit,pages:Math.ceil(result.total/limit)});
}));
router.get("/metrics/runs/:runId",requirePermission("growth.read"),asyncRoute(async(req,res)=>{
 const id=z.string().uuid().safeParse(req.params.runId);if(!id.success)throw badRequest("Invalid metric run ID");
 const result=await withTenant(req.auth.tenantId,async c=>{
  const found=await c.query("SELECT * FROM growth_metric_runs WHERE tenant_id=$1 AND id=$2",[req.auth.tenantId,id.data]);
  return found.rows[0]??null;
 },req.auth.userId);
 if(!result)throw notFound("Growth metric run not found");
 ok(res,result);
}));
export default router;
