import { Router } from "express";
import { z } from "zod";
import Decimal from "decimal.js";
import { withTenant } from "../db/pool.js";
import { authenticate } from "../middleware/auth.js";
import { requirePermission } from "../middleware/permissions.js";
import { asyncRoute,ok,pagination } from "../lib/http.js";
import { badRequest,conflict,notFound } from "../lib/errors.js";
import { writeAudit } from "../lib/audit.js";

const router=Router();
router.use(authenticate);
const contractSchema=z.object({
  vendorId:z.string().uuid(),
  contractNumber:z.string().trim().min(1).max(100),
  validFrom:z.string().date(),
  validTo:z.string().date().optional().nullable(),
  currency:z.string().regex(/^[A-Z]{3}$/)
}).strict().refine(body=>!body.validTo||body.validTo>=body.validFrom,{message:"validTo must be on or after validFrom",path:["validTo"]});
const rateSchema=z.object({
  rateCode:z.string().trim().min(1).max(80),
  description:z.string().trim().min(1).max(240),
  unit:z.string().trim().min(1).max(40),
  unitRate:z.string().regex(/^\\d{1,14}(\\.\\d{1,4})?$/),
  effectiveFrom:z.string().date(),
  effectiveTo:z.string().date().optional().nullable()
}).strict().refine(body=>!body.effectiveTo||body.effectiveTo>=body.effectiveFrom,{message:"effectiveTo must be on or after effectiveFrom",path:["effectiveTo"]});
const statusSchema=z.object({status:z.enum(["active","expired","terminated"])}).strict();

router.get("/",requirePermission("spend.read"),asyncRoute(async(req,res)=>{
 const {limit,offset,page}=pagination(req.query);
 const result=await withTenant(req.auth.tenantId,async client=>{
  const count=await client.query("SELECT count(*)::int AS total FROM vendor_contracts");
  const rows=await client.query(
   \`SELECT c.id,c.vendor_id,v.name AS vendor_name,c.contract_number,c.valid_from,c.valid_to,c.currency,c.status,c.created_at,
      (SELECT count(*)::int FROM contract_rates r WHERE r.tenant_id=c.tenant_id AND r.contract_id=c.id) AS rate_count
    FROM vendor_contracts c JOIN vendors v ON v.tenant_id=c.tenant_id AND v.id=c.vendor_id
    ORDER BY c.created_at DESC LIMIT $1 OFFSET $2\`,[limit,offset]);
  return {items:rows.rows,total:count.rows[0].total};
 },req.auth.userId);
 ok(res,{...result,page,limit,pages:Math.ceil(result.total/limit)});
}));

router.post("/",requirePermission("spend.write"),asyncRoute(async(req,res)=>{
 const parsed=contractSchema.safeParse(req.body);
 if(!parsed.success)throw badRequest("Contract validation failed",parsed.error.flatten());
 const body=parsed.data;
 const result=await withTenant(req.auth.tenantId,async client=>{
  const vendor=await client.query("SELECT id,status FROM vendors WHERE tenant_id=$1 AND id=$2",[req.auth.tenantId,body.vendorId]);
  if(!vendor.rowCount||vendor.rows[0].status!=="active")throw notFound("Active vendor not found");
  const inserted=await client.query(
   "INSERT INTO vendor_contracts(tenant_id,vendor_id,contract_number,valid_from,valid_to,currency,status) VALUES($1,$2,$3,$4,$5,$6,'draft') ON CONFLICT DO NOTHING RETURNING id,vendor_id,contract_number,valid_from,valid_to,currency,status,created_at",
   [req.auth.tenantId,body.vendorId,body.contractNumber,body.validFrom,body.validTo??null,body.currency]);
  if(!inserted.rowCount)throw conflict("Contract number already exists for this vendor");
  await writeAudit(client,{tenantId:req.auth.tenantId,actorId:req.auth.userId,action:"vendor_contract.created",resourceType:"vendor_contract",resourceId:inserted.rows[0].id,requestId:req.requestId});
  return inserted.rows[0];
 },req.auth.userId);
 ok(res,result,201);
}));

router.get("/:contractId/rates",requirePermission("spend.read"),asyncRoute(async(req,res)=>{
 const id=z.string().uuid().safeParse(req.params.contractId);
 if(!id.success)throw badRequest("Invalid contract ID");
 const result=await withTenant(req.auth.tenantId,async client=>{
  const contract=await client.query("SELECT id,status FROM vendor_contracts WHERE tenant_id=$1 AND id=$2",[req.auth.tenantId,id.data]);
  if(!contract.rowCount)throw notFound("Contract not found");
  const rates=await client.query(
   "SELECT id,rate_code,description,unit,unit_rate::text,effective_from,effective_to,created_at FROM contract_rates WHERE tenant_id=$1 AND contract_id=$2 ORDER BY rate_code,effective_from",
   [req.auth.tenantId,id.data]);
  return rates.rows;
 },req.auth.userId);
 ok(res,{items:result});
}));

router.post("/:contractId/rates",requirePermission("spend.write"),asyncRoute(async(req,res)=>{
 const id=z.string().uuid().safeParse(req.params.contractId);
 const parsed=rateSchema.safeParse(req.body);
 if(!id.success||!parsed.success)throw badRequest("Contract rate validation failed",parsed.success?undefined:parsed.error.flatten());
 const body=parsed.data;
 if(!new Decimal(body.unitRate).isFinite()||new Decimal(body.unitRate).lt(0))throw badRequest("Unit rate must be a non-negative decimal");
 const result=await withTenant(req.auth.tenantId,async client=>{
  const contract=await client.query(
   "SELECT id,status,valid_from,valid_to FROM vendor_contracts WHERE tenant_id=$1 AND id=$2 FOR UPDATE",
   [req.auth.tenantId,id.data]);
  if(!contract.rowCount)throw notFound("Contract not found");
  if(contract.rows[0].status!=="draft")throw conflict("Rates can only be added while a contract is in draft");
  if(body.effectiveFrom<contract.rows[0].valid_from||(contract.rows[0].valid_to&&(!body.effectiveTo||body.effectiveTo>contract.rows[0].valid_to)))throw badRequest("Rate effective dates must be within the contract validity period");
  const overlap=await client.query(
   \`SELECT id FROM contract_rates WHERE tenant_id=$1 AND contract_id=$2 AND rate_code=$3
    AND daterange(effective_from,COALESCE(effective_to,'infinity'::date),'[]')
      && daterange($4::date,COALESCE($5::date,'infinity'::date),'[]') LIMIT 1\`,
   [req.auth.tenantId,id.data,body.rateCode,body.effectiveFrom,body.effectiveTo??null]);
  if(overlap.rowCount)throw conflict("Rate code has an overlapping effective period");
  let inserted;
  try{
   inserted=await client.query(
    "INSERT INTO contract_rates(tenant_id,contract_id,rate_code,description,unit,unit_rate,effective_from,effective_to) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id,rate_code,description,unit,unit_rate::text,effective_from,effective_to,created_at",
    [req.auth.tenantId,id.data,body.rateCode,body.description,body.unit,body.unitRate,body.effectiveFrom,body.effectiveTo??null]);
  }catch(error){
   if(error.code==="P0001")throw conflict("Rate code has an overlapping effective period");
   throw error;
  }
  await writeAudit(client,{tenantId:req.auth.tenantId,actorId:req.auth.userId,action:"contract_rate.created",resourceType:"contract_rate",resourceId:inserted.rows[0].id,requestId:req.requestId,metadata:{contractId:id.data,rateCode:body.rateCode}});
  return inserted.rows[0];
 },req.auth.userId);
 ok(res,result,201);
}));

router.patch("/:contractId/status",requirePermission("spend.write"),asyncRoute(async(req,res)=>{
 const id=z.string().uuid().safeParse(req.params.contractId);
 const parsed=statusSchema.safeParse(req.body);
 if(!id.success||!parsed.success)throw badRequest("Contract status update is invalid",parsed.success?undefined:parsed.error.flatten());
 const result=await withTenant(req.auth.tenantId,async client=>{
  const updated=await client.query(
   "UPDATE vendor_contracts SET status=$3 WHERE tenant_id=$1 AND id=$2 RETURNING id,vendor_id,contract_number,valid_from,valid_to,currency,status",
   [req.auth.tenantId,id.data,parsed.data.status]);
  if(!updated.rowCount)throw notFound("Contract not found");
  await writeAudit(client,{tenantId:req.auth.tenantId,actorId:req.auth.userId,action:"vendor_contract.status_changed",resourceType:"vendor_contract",resourceId:id.data,requestId:req.requestId,metadata:{status:parsed.data.status}});
  return updated.rows[0];
 },req.auth.userId);
 ok(res,result);
}));
export default router;
