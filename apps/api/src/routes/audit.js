import {Router} from "express";
import {z} from "zod";
import {withTenant} from "../db/pool.js";
import {authenticate} from "../middleware/auth.js";
import {requirePermission} from "../middleware/permissions.js";
import {asyncRoute,ok,pagination} from "../lib/http.js";
import {badRequest} from "../lib/errors.js";
const router=Router();router.use(authenticate);
const timestamp=z.string().datetime({offset:true}),uuid=z.string().uuid();
router.get("/",requirePermission("audit.read"),asyncRoute(async(req,res)=>{
 const filters={from:null,to:null,actorId:null,action:null,resourceType:null};
 if(req.query.from!==undefined){const parsed=timestamp.safeParse(req.query.from);if(!parsed.success)throw badRequest("Invalid audit from timestamp");filters.from=parsed.data;}
 if(req.query.to!==undefined){const parsed=timestamp.safeParse(req.query.to);if(!parsed.success)throw badRequest("Invalid audit to timestamp");filters.to=parsed.data;}
 if(filters.from&&filters.to&&filters.from>filters.to)throw badRequest("Audit from timestamp must be on or before to");
 if(req.query.actorId!==undefined){const parsed=uuid.safeParse(req.query.actorId);if(!parsed.success)throw badRequest("Invalid audit actor ID");filters.actorId=parsed.data;}
 if(req.query.action!==undefined){const parsed=z.string().trim().min(1).max(120).safeParse(req.query.action);if(!parsed.success)throw badRequest("Invalid audit action filter");filters.action=parsed.data;}
 if(req.query.resourceType!==undefined){const parsed=z.string().trim().min(1).max(80).safeParse(req.query.resourceType);if(!parsed.success)throw badRequest("Invalid audit resource type filter");filters.resourceType=parsed.data;}
 const {limit,offset,page}=pagination(req.query);
 const result=await withTenant(req.auth.tenantId,async client=>{
  const params=[filters.from,filters.to,filters.actorId,filters.action,filters.resourceType];
  const where=`($1::timestamptz IS NULL OR created_at >= $1) AND ($2::timestamptz IS NULL OR created_at <= $2)
   AND ($3::uuid IS NULL OR actor_id=$3) AND ($4::varchar IS NULL OR action=$4) AND ($5::varchar IS NULL OR resource_type=$5)`;
  const count=await client.query("SELECT count(*)::int AS total FROM audit_events WHERE "+where,params);
  const rows=await client.query(`SELECT id,actor_id AS "actorId",action,resource_type AS "resourceType",resource_id AS "resourceId",
   request_id AS "requestId",outcome,metadata,created_at AS "createdAt"
   FROM audit_events WHERE ${where} ORDER BY created_at DESC,id DESC LIMIT $6 OFFSET $7`,[...params,limit,offset]);
  return {items:rows.rows,total:count.rows[0].total};
 },req.auth.userId);
 ok(res,{...result,page,limit,pages:Math.ceil(result.total/limit),filters});
}));
export default router;
