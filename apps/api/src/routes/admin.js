import { Router } from "express";
import { z } from "zod";
import { withTenant } from "../db/pool.js";
import { authenticate } from "../middleware/auth.js";
import { requirePermission } from "../middleware/permissions.js";
import { asyncRoute,ok } from "../lib/http.js";
import { badRequest,forbidden } from "../lib/errors.js";
import { getWorkspace,updateWorkspace,listMembers,updateMember } from "../services/workspace-service.js";

const router=Router();
router.use(authenticate);
const workspaceSchema=z.object({name:z.string().trim().min(2).max(120)}).strict();
const memberSchema=z.object({
  role:z.enum(["finance_admin","finance_reviewer","operations_manager","analyst","auditor","viewer"]).optional(),
  status:z.enum(["active","disabled"]).optional()
}).strict();

router.get("/workspace",asyncRoute(async(req,res)=>{
  const result=await withTenant(req.auth.tenantId,client=>getWorkspace(client,{tenantId:req.auth.tenantId}),req.auth.userId);
  ok(res,result);
}));
router.patch("/workspace",asyncRoute(async(req,res)=>{
  if(!["tenant_owner","platform_admin"].includes(req.auth.role))throw forbidden("Only a workspace owner can rename the workspace");
  const parsed=workspaceSchema.safeParse(req.body);
  if(!parsed.success)throw badRequest("Workspace validation failed",parsed.error.flatten());
  const result=await withTenant(req.auth.tenantId,client=>updateWorkspace(client,{
    tenantId:req.auth.tenantId,actorId:req.auth.userId,requestId:req.requestId,name:parsed.data.name
  }),req.auth.userId);
  ok(res,result);
}));
router.get("/members",requirePermission("users.manage"),asyncRoute(async(req,res)=>{
  const result=await withTenant(req.auth.tenantId,client=>listMembers(client,{tenantId:req.auth.tenantId}),req.auth.userId);
  ok(res,result);
}));
router.patch("/members/:userId",requirePermission("users.manage"),asyncRoute(async(req,res)=>{
  const id=z.string().uuid().safeParse(req.params.userId);
  if(!id.success)throw badRequest("Invalid member ID");
  const parsed=memberSchema.safeParse(req.body);
  if(!parsed.success)throw badRequest("Member update validation failed",parsed.error.flatten());
  const result=await withTenant(req.auth.tenantId,client=>updateMember(client,{
    tenantId:req.auth.tenantId,actorId:req.auth.userId,requestId:req.requestId,userId:id.data,body:parsed.data
  }),req.auth.userId);
  ok(res,result);
}));
export default router;
