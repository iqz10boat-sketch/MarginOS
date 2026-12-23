import { Router } from "express";
import { z } from "zod";
import { withTenant } from "../db/pool.js";
import { authenticate } from "../middleware/auth.js";
import { requirePermission } from "../middleware/permissions.js";
import { asyncRoute, ok, pagination } from "../lib/http.js";
import { badRequest } from "../lib/errors.js";
import { createImportBatch, listImportBatches, getImportBatch, commitImportBatch } from "../services/import-service.js";

const router = Router();
router.use(authenticate);
const datasets = ["cost.activities","cost.records","growth.spend","ops.events"];
const createSchema = z.object({
  dataset: z.enum(datasets),
  fileName: z.string().trim().min(1).max(240),
  csv: z.string().min(1)
}).strict();

router.post("/batches", requirePermission("imports.write"), asyncRoute(async (req,res) => {
  const parsed = createSchema.safeParse(req.body);
  if (!parsed.success) throw badRequest("Import batch validation failed", parsed.error.flatten());
  const result = await withTenant(req.auth.tenantId, client => createImportBatch(client,{
    tenantId:req.auth.tenantId,actorId:req.auth.userId,requestId:req.requestId,body:parsed.data
  }),req.auth.userId);
  ok(res,result,201);
}));

router.get("/batches", requirePermission("imports.read"), asyncRoute(async (req,res) => {
  const {limit,offset,page}=pagination(req.query);
  const result=await withTenant(req.auth.tenantId,client=>listImportBatches(client,{limit,offset}),req.auth.userId);
  ok(res,{...result,page,limit,pages:Math.ceil(result.total/limit)});
}));

router.get("/batches/:batchId", requirePermission("imports.read"), asyncRoute(async (req,res) => {
  const id=z.string().uuid().safeParse(req.params.batchId);
  if(!id.success)throw badRequest("Invalid import batch ID");
  const result=await withTenant(req.auth.tenantId,client=>getImportBatch(client,{tenantId:req.auth.tenantId,batchId:id.data}),req.auth.userId);
  ok(res,result);
}));

router.post("/batches/:batchId/commit", requirePermission("imports.write"), asyncRoute(async (req,res) => {
  const id=z.string().uuid().safeParse(req.params.batchId);
  if(!id.success)throw badRequest("Invalid import batch ID");
  const result=await withTenant(req.auth.tenantId,client=>commitImportBatch(client,{
    tenantId:req.auth.tenantId,actorId:req.auth.userId,requestId:req.requestId,batchId:id.data
  }),req.auth.userId);
  ok(res,result);
}));
export default router;
