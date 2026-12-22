import {Router} from "express";
import {z} from "zod";
import {withTenant} from "../db/pool.js";
import {authenticate} from "../middleware/auth.js";
import {requirePermission} from "../middleware/permissions.js";
import {asyncRoute,ok,pagination} from "../lib/http.js";
import {badRequest,notFound} from "../lib/errors.js";
import {
  ingestOperationalEvent,listOperationalEvents,listOperationalExceptions,
  getOperationalException,resolveOperationalException
} from "../services/opsradar-service.js";

const router=Router();
router.use(authenticate);
const eventTypes=["TASK_FAILED","DELIVERY_FAILED","PICKUP_FAILED","SERVICE_FAILED","SLA_BREACHED","TASK_DELAYED","TASK_COMPLETED","TASK_DISPATCHED","VEHICLE_IDLE","OUT_OF_STOCK","TASK_CANCELLED"];
const entityTypes=["order","delivery_task","pickup_task","service_task","vehicle","trip","vendor","warehouse","worker","customer"];
const eventSchema=z.object({
  entityType:z.enum(entityTypes),entityId:z.string().trim().min(1).max(160),
  eventType:z.enum(eventTypes),eventTimestamp:z.string().datetime({offset:true}),
  sourceSystem:z.string().trim().min(1).max(80),sourceEventId:z.string().trim().min(1).max(160),
  sourceRecordId:z.string().trim().min(1).max(160),correlationId:z.string().trim().max(160).optional().nullable(),
  schemaVersion:z.string().trim().min(1).max(32).default("1.0"),attributes:z.record(z.unknown()).default({})
}).strict();
function parseUuid(value,label){const parsed=z.string().uuid().safeParse(value);if(!parsed.success)throw badRequest("Invalid "+label);return parsed.data;}

router.post("/events",requirePermission("ops.write"),asyncRoute(async(req,res)=>{
  const parsed=eventSchema.safeParse(req.body);
  if(!parsed.success)throw badRequest("Operational event validation failed",parsed.error.flatten());
  if(Buffer.byteLength(JSON.stringify(parsed.data.attributes),"utf8")>10000)throw badRequest("Event attributes exceed the 10 KB limit");
  const result=await withTenant(req.auth.tenantId,client=>ingestOperationalEvent(client,{
    tenantId:req.auth.tenantId,actorId:req.auth.userId,requestId:req.requestId,event:parsed.data
  }),req.auth.userId);
  ok(res,result,result.duplicate?200:201);
}));
router.get("/events",requirePermission("ops.read"),asyncRoute(async(req,res)=>{
  const {limit,offset,page}=pagination(req.query),filters={};
  if(req.query.entityType){if(!entityTypes.includes(req.query.entityType))throw badRequest("Invalid entityType filter");filters.entityType=req.query.entityType;}
  if(req.query.eventType){if(!eventTypes.includes(req.query.eventType))throw badRequest("Invalid eventType filter");filters.eventType=req.query.eventType;}
  for(const field of ["from","to"]){
    if(req.query[field]){
      const parsed=z.string().datetime({offset:true}).safeParse(req.query[field]);
      if(!parsed.success)throw badRequest("Invalid "+field+" timestamp");
      filters[field]=parsed.data;
    }
  }
  const result=await withTenant(req.auth.tenantId,client=>listOperationalEvents(client,{
    tenantId:req.auth.tenantId,filters,limit,offset
  }),req.auth.userId);
  ok(res,{...result,page,limit,pages:Math.ceil(result.total/limit)});
}));
router.get("/exceptions",requirePermission("ops.read"),asyncRoute(async(req,res)=>{
  const {limit,offset,page}=pagination(req.query),status=req.query.status??"open",severity=req.query.severity??null;
  if(!["open","resolved","accepted_risk","all"].includes(status))throw badRequest("Invalid exception status filter");
  if(severity&&!["low","medium","high","critical"].includes(severity))throw badRequest("Invalid exception severity filter");
  const result=await withTenant(req.auth.tenantId,client=>listOperationalExceptions(client,{
    tenantId:req.auth.tenantId,status,severity,limit,offset
  }),req.auth.userId);
  ok(res,{...result,page,limit,pages:Math.ceil(result.total/limit)});
}));
router.get("/exceptions/:exceptionId",requirePermission("ops.read"),asyncRoute(async(req,res)=>{
  const exceptionId=parseUuid(req.params.exceptionId,"exception identifier");
  const result=await withTenant(req.auth.tenantId,client=>getOperationalException(client,{
    tenantId:req.auth.tenantId,exceptionId
  }),req.auth.userId);
  if(!result)throw notFound("Operational exception not found");
  ok(res,result);
}));
router.post("/exceptions/:exceptionId/resolve",requirePermission("ops.write"),asyncRoute(async(req,res)=>{
  const exceptionId=parseUuid(req.params.exceptionId,"exception identifier");
  const body=z.object({resolution:z.enum(["resolved","accepted_risk"]),resolutionNote:z.string().trim().min(8).max(2000)}).strict().safeParse(req.body);
  if(!body.success)throw badRequest("Exception resolution validation failed",body.error.flatten());
  const result=await withTenant(req.auth.tenantId,client=>resolveOperationalException(client,{
    tenantId:req.auth.tenantId,actorId:req.auth.userId,requestId:req.requestId,exceptionId,...body.data
  }),req.auth.userId);
  ok(res,result);
}));
export default router;
