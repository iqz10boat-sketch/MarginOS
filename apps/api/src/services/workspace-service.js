import { writeAudit } from "../lib/audit.js";
import { badRequest, conflict, forbidden, notFound } from "../lib/errors.js";

const assignableRoles=["finance_admin","finance_reviewer","operations_manager","analyst","auditor","viewer"];

export async function getWorkspace(client,{tenantId}) {
  const result=await client.query(
    "SELECT id,name,status,settings,created_at,updated_at FROM tenants WHERE id=$1",[tenantId]);
  if(!result.rowCount)throw notFound("Workspace not found");
  return result.rows[0];
}

export async function updateWorkspace(client,{tenantId,actorId,requestId,name}) {
  const result=await client.query(
    "UPDATE tenants SET name=$2,updated_at=now() WHERE id=$1 RETURNING id,name,status,settings,created_at,updated_at",
    [tenantId,name]);
  if(!result.rowCount)throw notFound("Workspace not found");
  await writeAudit(client,{tenantId,actorId,action:"workspace.updated",resourceType:"tenant",resourceId:tenantId,requestId,metadata:{fields:["name"]}});
  return result.rows[0];
}

export async function listMembers(client,{tenantId}) {
  const result=await client.query(
    \`SELECT m.user_id,u.email,u.display_name,m.role,m.status,m.created_at
     FROM memberships m JOIN users u ON u.id=m.user_id
     WHERE m.tenant_id=$1 ORDER BY CASE m.role WHEN 'tenant_owner' THEN 0 WHEN 'platform_admin' THEN 1 ELSE 2 END,u.email\`,
    [tenantId]);
  return {items:result.rows,total:result.rowCount,
    activeCount:result.rows.filter(row=>row.status==="active").length,
    disabledCount:result.rows.filter(row=>row.status==="disabled").length,
    invitedCount:result.rows.filter(row=>row.status==="invited").length};
}

export async function updateMember(client,{tenantId,actorId,requestId,userId,body}) {
  if(userId===actorId)throw badRequest("You cannot change your own workspace membership");
  const current=await client.query(
    "SELECT role,status FROM memberships WHERE tenant_id=$1 AND user_id=$2 FOR UPDATE",[tenantId,userId]);
  if(!current.rowCount)throw notFound("Workspace member not found");
  if(["tenant_owner","platform_admin"].includes(current.rows[0].role)) {
    throw forbidden("Owner and platform administrator memberships cannot be changed from this screen");
  }
  if(body.role && !assignableRoles.includes(body.role))throw badRequest("Role is not assignable from workspace settings");
  if(!body.role && !body.status)throw badRequest("Provide a role or membership status change");
  const nextRole=body.role??current.rows[0].role;
  const nextStatus=body.status??current.rows[0].status;
  const result=await client.query(
    \`UPDATE memberships SET role=$3,status=$4
     WHERE tenant_id=$1 AND user_id=$2
     RETURNING user_id,role,status,created_at\`,
    [tenantId,userId,nextRole,nextStatus]);
  await writeAudit(client,{tenantId,actorId,action:"workspace.member_updated",resourceType:"membership",resourceId:userId,requestId,
    metadata:{previousRole:current.rows[0].role,role:nextRole,previousStatus:current.rows[0].status,status:nextStatus}});
  return result.rows[0];
}
