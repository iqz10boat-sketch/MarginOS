import {Router} from "express";
import rateLimit from "express-rate-limit";
import {z} from "zod";
import {withTenant} from "../db/pool.js";
import {authenticate} from "../middleware/auth.js";
import {hasPermission} from "../middleware/permissions.js";
import {asyncRoute,ok,pagination} from "../lib/http.js";
import {badRequest,forbidden,notFound} from "../lib/errors.js";
import {IMPORT_TEMPLATES} from "../services/import-engine.js";
import {commitImportBatch,getImportBatch,listImportBatches,stageImportBatch} from "../services/import-service.js";
const router=Router();router.use(authenticate);
const stageLimiter=rateLimit({windowMs:60_000,max:10,standardHeaders:true,legacyHeaders:false});
const commitLimiter=rateLimit({windowMs:60_000,max:20,standardHeaders:true,legacyHeaders:false});
const stageSchema=z.object({
  sourceType:z.enum(["ops_event","cost_activity","cost_record","growth_spend","spend_vendor","spend_purchase_order","spend_goods_receipt","spend_invoice"]),
  fileName:z.string().trim().min(1).max(160),csvText:z.string().min(1).max(1_500_000)
}).strict();
function permissionFor(sourceType,kind) {
  const template=IMPORT_TEMPLATES[sourceType];
  if(!template)throw badRequest("Unsupported import source type");
  return kind==="write"?template.writePermission:template.readPermission;
}
router.get("/capabilities",asyncRoute(async(req,res)=>{
  const templates=Object.entries(IMPORT_TEMPLATES).map(([id,item])=>({
    id,title:item.title,description:item.description,requiredColumns:item.required,
    optionalColumns:item.optional,columns:item.columns,exampleCsv:item.exampleCsv??null,
    canRead:hasPermission(req.auth.role,item.readPermission),
    canImport:hasPermission(req.auth.role,item.writePermission)
  }));
  ok(res,{templates,limits:{maxFileBytes:1_500_000,maxRows:500,maxColumns:32,maxCellCharacters:4_000}});
}));
router.get("/batches",asyncRoute(async(req,res)=>{
  const {limit,offset,page}=pagination(req.query);
  const sourceTypes=Object.entries(IMPORT_TEMPLATES)
    .filter(([,item])=>hasPermission(req.auth.role,item.readPermission)).map(([id])=>id);
  const result=await withTenant(req.auth.tenantId,client=>listImportBatches(client,{
    tenantId:req.auth.tenantId,limit,offset,sourceTypes
  }),req.auth.userId);
  ok(res,{...result,page,limit,pages:Math.ceil(result.total/limit)});
}));
router.post("/batches",stageLimiter,asyncRoute(async(req,res)=>{
  const parsed=stageSchema.safeParse(req.body);
  if(!parsed.success)throw badRequest("Import staging request validation failed",parsed.error.flatten());
  const sourceType=parsed.data.sourceType;
  if(!hasPermission(req.auth.role,permissionFor(sourceType,"write")))throw forbidden("Your role cannot import this source type");
  const safeFileName=parsed.data.fileName.split(/[\\/]/).pop();
  if(!safeFileName||safeFileName==="."||safeFileName==="..")throw badRequest("Invalid file name");
  const result=await withTenant(req.auth.tenantId,client=>stageImportBatch(client,{
    tenantId:req.auth.tenantId,actorId:req.auth.userId,requestId:req.requestId,
    sourceType,fileName:safeFileName,csvText:parsed.data.csvText
  }),req.auth.userId);
  ok(res,result,result.duplicateUpload?200:201);
}));
router.get("/batches/:batchId",asyncRoute(async(req,res)=>{
  const batchId=z.string().uuid().safeParse(req.params.batchId);
  if(!batchId.success)throw badRequest("Invalid import batch ID");
  const result=await withTenant(req.auth.tenantId,async client=>{
    const batch=await getImportBatch(client,{tenantId:req.auth.tenantId,batchId:batchId.data});
    if(!hasPermission(req.auth.role,permissionFor(batch.sourceType,"read")))throw notFound("Import batch not found");
    return batch;
  },req.auth.userId);
  ok(res,result);
}));
router.post("/batches/:batchId/commit",commitLimiter,asyncRoute(async(req,res)=>{
  const batchId=z.string().uuid().safeParse(req.params.batchId);
  if(!batchId.success)throw badRequest("Invalid import batch ID");
  const result=await withTenant(req.auth.tenantId,async client=>{
    const found=await client.query("SELECT source_type FROM import_batches WHERE tenant_id=$1 AND id=$2",[req.auth.tenantId,batchId.data]);
    if(!found.rowCount)throw notFound("Import batch not found");
    if(!hasPermission(req.auth.role,permissionFor(found.rows[0].source_type,"write")))throw forbidden("Your role cannot commit this import source type");
    return commitImportBatch(client,{tenantId:req.auth.tenantId,actorId:req.auth.userId,requestId:req.requestId,batchId:batchId.data});
  },req.auth.userId);
  ok(res,result);
}));
export default router;
