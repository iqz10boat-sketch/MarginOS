import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";

test("Workspace Settings enforce tenant membership administration safeguards", {
  skip: process.env.RUN_DB_INTEGRATION_TESTS !== "true"
}, async (t) => {
  const { createApp } = await import("../src/app.js");
  const { pool, withTenant } = await import("../src/db/pool.js");
  const server=createApp().listen(0,"127.0.0.1");
  await once(server,"listening");
  const base="http://127.0.0.1:"+server.address().port;
  t.after(async()=>{await new Promise(resolve=>server.close(resolve));await pool.end();});
  async function call(path,{method="GET",body,token}={}) {
    const headers=new Headers();
    if(token)headers.set("Authorization","Bearer "+token);
    if(body!==undefined)headers.set("Content-Type","application/json");
    const response=await fetch(base+path,{method,headers,body:body===undefined?undefined:JSON.stringify(body)});
    return {status:response.status,payload:await response.json().catch(()=>({}))};
  }
  const first=await call("/api/v1/auth/register",{method:"POST",body:{
    organisationName:"Workspace Admin Test",email:"workspace-"+randomUUID()+"@example.test",
    password:"Test-password-2026-strong"
  }});
  assert.equal(first.status,201);
  const owner=first.payload.data;
  const workspace=await call("/api/v1/admin/workspace",{token:owner.accessToken});
  assert.equal(workspace.status,200);
  assert.equal(workspace.payload.data.name,"Workspace Admin Test");
  const renamed=await call("/api/v1/admin/workspace",{method:"PATCH",token:owner.accessToken,body:{name:"Workspace Admin Updated"}});
  assert.equal(renamed.status,200);
  assert.equal(renamed.payload.data.name,"Workspace Admin Updated");
  const selfChange=await call("/api/v1/admin/members/"+owner.user.id,{method:"PATCH",token:owner.accessToken,body:{role:"viewer"}});
  assert.equal(selfChange.status,400);

  const memberPassword="Test-password-2026-strong";
  const second=await call("/api/v1/auth/register",{method:"POST",body:{
    organisationName:"Member's Other Workspace",email:"member-"+randomUUID()+"@example.test",
    password:memberPassword
  }});
  assert.equal(second.status,201);
  const member=second.payload.data;
  await withTenant(owner.tenant.id,client=>client.query(
    "INSERT INTO memberships(tenant_id,user_id,role,status,created_at) VALUES($1,$2,'analyst','active','2000-01-01T00:00:00Z')",
    [owner.tenant.id,member.user.id]
  ),owner.user.id);

  const members=await call("/api/v1/admin/members",{token:owner.accessToken});
  assert.equal(members.status,200);
  assert.equal(members.payload.data.total,2);
  const updated=await call("/api/v1/admin/members/"+member.user.id,{method:"PATCH",token:owner.accessToken,body:{role:"viewer"}});
  assert.equal(updated.status,200);
  assert.equal(updated.payload.data.role,"viewer");

  const otherTenantMembers=await call("/api/v1/admin/members",{token:member.accessToken});
  assert.equal(otherTenantMembers.status,200);
  assert.equal(otherTenantMembers.payload.data.total,1);
  const tenantScopedLogin=await call("/api/v1/auth/login",{method:"POST",body:{
    email:member.user.email,password:memberPassword
  }});
  assert.equal(tenantScopedLogin.status,200);
  assert.equal(tenantScopedLogin.payload.data.tenant.id,owner.tenant.id);

  const disabled=await call("/api/v1/admin/members/"+member.user.id,{method:"PATCH",token:owner.accessToken,body:{status:"disabled"}});
  assert.equal(disabled.status,200);
  assert.equal(disabled.payload.data.status,"disabled");
  const revoked=await call("/api/v1/admin/workspace",{token:tenantScopedLogin.payload.data.accessToken});
  assert.equal(revoked.status,401);

  const audit=await call("/api/v1/audit/events?action=workspace.member_updated",{token:owner.accessToken});
  assert.equal(audit.status,200);
  assert.equal(audit.payload.data.total,2);
});
