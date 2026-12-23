import { Router } from "express";
import { z } from "zod";
import { withTenant } from "../db/pool.js";
import { authenticate } from "../middleware/auth.js";
import { requirePermission } from "../middleware/permissions.js";
import { asyncRoute,ok,pagination } from "../lib/http.js";
import { badRequest } from "../lib/errors.js";
import { createReportRun,listReportRuns,getReportRun } from "../services/report-service.js";

const router=Router();
router.use(authenticate);
const createSchema=z.object({
  reportType:z.enum(["workspace_summary","finance_summary","growth_summary","operations_summary"]),
  name:z.string().trim().min(2).max(180),
  from:z.string().datetime({offset:true}).optional(),
  to:z.string().datetime({offset:true}).optional()
}).strict();

router.post("/runs",requirePermission("reports.write"),asyncRoute(async(req,res)=>{
  const parsed=createSchema.safeParse(req.body);
  if(!parsed.success)throw badRequest("Report request validation failed",parsed.error.flatten());
  const result=await withTenant(req.auth.tenantId,client=>createReportRun(client,{
    tenantId:req.auth.tenantId,actorId:req.auth.userId,requestId:req.requestId,body:parsed.data
  }),req.auth.userId);
  ok(res,result,201);
}));
router.get("/runs",requirePermission("reports.read"),asyncRoute(async(req,res)=>{
  const {limit,offset,page}=pagination(req.query);
  const result=await withTenant(req.auth.tenantId,client=>listReportRuns(client,{limit,offset}),req.auth.userId);
  ok(res,{...result,page,limit,pages:Math.ceil(result.total/limit)});
}));
router.get("/runs/:reportId",requirePermission("reports.read"),asyncRoute(async(req,res)=>{
  const parsed=z.string().uuid().safeParse(req.params.reportId);
  if(!parsed.success)throw badRequest("Invalid report ID");
  const result=await withTenant(req.auth.tenantId,client=>getReportRun(client,{tenantId:req.auth.tenantId,reportId:parsed.data}),req.auth.userId);
  ok(res,result);
}));
export default router;
