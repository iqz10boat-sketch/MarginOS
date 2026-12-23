import { useEffect, useState } from "react";
import { api } from "../api.js";
import { useAuth } from "../auth.jsx";

const roles=["finance_admin","finance_reviewer","operations_manager","analyst","auditor","viewer"];
const dateTime=value=>value?new Date(value).toLocaleString():"—";
const displayRole=value=>value?.replaceAll("_"," ")||"—";

export default function Settings(){
 const {session}=useAuth();
 const canRename=["tenant_owner","platform_admin"].includes(session?.tenant?.role);
 const canManage=["tenant_owner","platform_admin","finance_admin"].includes(session?.tenant?.role);
 const [workspace,setWorkspace]=useState(null);
 const [workspaceName,setWorkspaceName]=useState("");
 const [members,setMembers]=useState([]);
 const [drafts,setDrafts]=useState({});
 const [loading,setLoading]=useState(true);
 const [savingWorkspace,setSavingWorkspace]=useState(false);
 const [savingMember,setSavingMember]=useState("");
 const [error,setError]=useState("");
 const [notice,setNotice]=useState("");

 async function load(){
  setLoading(true);setError("");
  try{
   const current=await api("/admin/workspace");
   setWorkspace(current);setWorkspaceName(current.name);
   if(canManage){
    const result=await api("/admin/members");
    setMembers(result.items);
    setDrafts(Object.fromEntries(result.items.map(item=>[item.user_id,{role:item.role,status:item.status}])));
   }
  }catch(err){setError(err.message);}
  finally{setLoading(false);}
 }
 useEffect(()=>{load();},[]);

 async function saveWorkspace(event){
  event.preventDefault();setSavingWorkspace(true);setError("");setNotice("");
  try{
   const result=await api("/admin/workspace",{method:"PATCH",body:JSON.stringify({name:workspaceName})});
   setWorkspace(result);setNotice("Workspace name updated and written to the audit log.");
  }catch(err){setError(err.message);}
  finally{setSavingWorkspace(false);}
 }
 function patchMember(userId,key,value){
  setDrafts(current=>({...current,[userId]:{...current[userId],[key]:value}}));
 }
 async function saveMember(userId){
  setSavingMember(userId);setError("");setNotice("");
  try{
   const current=members.find(item=>item.user_id===userId);
   const draft=drafts[userId];
   const body={};
   if(draft.role!==current.role)body.role=draft.role;
   if(draft.status!==current.status)body.status=draft.status;
   if(!Object.keys(body).length)throw new Error("There are no membership changes to save.");
   await api("/admin/members/"+userId,{method:"PATCH",body:JSON.stringify(body)});
   setNotice("Workspace membership updated. The member's next request will be checked against the new role/status.");
   await load();
  }catch(err){setError(err.message);}
  finally{setSavingMember("");}
 }
 const active=members.filter(item=>item.status==="active").length;
 const disabled=members.filter(item=>item.status==="disabled").length;

 return <section className="page-section">
  <div className="page-heading"><div><div className="eyebrow">WORKSPACE CONFIGURATION</div><h1>Settings</h1><p className="muted">Manage workspace identity and tenant-scoped membership access.</p></div><button className="button button-secondary" onClick={load}>↻ Refresh</button></div>
  {error&&<div className="form-error page-alert" role="alert">{error}</div>}
  {notice&&<div className="success-message page-alert" role="status">{notice}</div>}
  {loading?<div className="table-state">Loading workspace settings…</div>:workspace&&<>
   <form className="data-panel settings-workspace" onSubmit={saveWorkspace}>
    <div className="panel-head"><div><div className="eyebrow">WORKSPACE IDENTITY</div><h2>Workspace profile</h2><p className="muted">Changes apply only to this tenant.</p></div><span className="status-chip active">{workspace.status}</span></div>
    <div className="settings-form-body">
     <label>Workspace name<input required minLength={2} maxLength={120} value={workspaceName} onChange={e=>setWorkspaceName(e.target.value)} disabled={!canRename}/></label>
     <div className="settings-meta"><div><small>WORKSPACE ID</small><strong>{workspace.id}</strong></div><div><small>CREATED</small><strong>{dateTime(workspace.created_at)}</strong></div><div><small>YOUR ROLE</small><strong>{displayRole(session?.tenant?.role)}</strong></div></div>
     {canRename?<div className="settings-actions"><span className="muted">Only an owner can rename the workspace.</span><button className="button button-primary" disabled={savingWorkspace||workspaceName.trim()===workspace.name}>{savingWorkspace?"Saving…":"Save workspace name"}</button></div>:<p className="muted settings-readonly-note">Workspace profile is read-only for your current role.</p>}
    </div>
   </form>

   {canManage&&<div className="data-panel settings-members">
    <div className="panel-head"><div><div className="eyebrow">ACCESS CONTROL</div><h2>Workspace members</h2><p className="muted">Role permissions are enforced on the server for every request.</p></div><span className="status-chip neutral">{members.length} MEMBER(S)</span></div>
    <div className="settings-member-summary"><span>{active} active</span><span>{disabled} disabled</span><span>{members.length-active-disabled} invited</span></div>
    <div className="table-wrap"><table><thead><tr><th>MEMBER</th><th>ROLE</th><th>STATUS</th><th>JOINED</th><th></th></tr></thead><tbody>
     {members.map(item=>{
      const draft=drafts[item.user_id]||{role:item.role,status:item.status};
      const protectedMember=["tenant_owner","platform_admin"].includes(item.role);
      const self=item.user_id===session?.user?.id;
      const editable=!protectedMember&&!self;
      return <tr key={item.user_id}>
       <td><strong>{item.display_name||item.email}</strong><small className="cell-sub">{item.email}</small></td>
       <td>{editable?<select className="settings-select" value={draft.role} onChange={e=>patchMember(item.user_id,"role",e.target.value)}>{roles.map(role=><option key={role} value={role}>{displayRole(role)}</option>)}</select>:<span>{displayRole(item.role)}</span>}</td>
       <td>{editable?<select className="settings-select" value={draft.status==="invited"?"active":draft.status} onChange={e=>patchMember(item.user_id,"status",e.target.value)}><option value="active">Active</option><option value="disabled">Disabled</option></select>:<span className={"status-chip "+(item.status==="active"?"active":"neutral")}>{item.status}</span>}</td>
       <td>{dateTime(item.created_at)}</td>
       <td>{editable?<button className="table-action" disabled={savingMember===item.user_id||(draft.role===item.role&&draft.status===item.status)} onClick={()=>saveMember(item.user_id)}>{savingMember===item.user_id?"Saving…":"Save"}</button>:<small className="muted">{self?"You":"Protected"}</small>}</td>
      </tr>;
     })}
    </tbody></table>{!members.length&&<div className="table-state">No workspace members found.</div>}</div>
    <div className="panel-foot"><span>Memberships are tenant-scoped · Changes are audited</span><span>No invitation provider configured</span></div>
   </div>}

   <div className="notice"><span className="notice-mark">i</span><div><strong>Administration boundary</strong><p>Owners and platform administrators cannot be modified from this screen. You cannot change your own membership. Disabling a member deactivates access to this workspace but does not delete the global user account. Invitation delivery, MFA, SSO and password reset are not implemented.</p></div></div>
  </>}
 </section>;
}
