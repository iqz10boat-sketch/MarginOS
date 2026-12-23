import {useEffect,useState} from "react";
import {api} from "../api.js";
const dateTime=v=>v?new Date(v).toLocaleString():"—";
export default function AuditLog(){
 const [data,setData]=useState({items:[],total:0}),[loading,setLoading]=useState(true),[error,setError]=useState("");
 const [action,setAction]=useState(""),[resourceType,setResourceType]=useState(""),[page,setPage]=useState(1);
 async function load(nextPage=1,actionValue=action,resourceValue=resourceType){
  setLoading(true);setError("");
  try{const p=new URLSearchParams({page:String(nextPage),limit:"50"});if(actionValue)p.set("action",actionValue);if(resourceValue)p.set("resourceType",resourceValue);
   const result=await api("/audit?"+p.toString());setData(result);setPage(nextPage);}
  catch(e){setError(e.message);}finally{setLoading(false);}
 }
 function clear(){setAction("");setResourceType("");load(1,"","");}
 useEffect(()=>{load(1,"","");},[]);
 return <section className="page-section">
  <div className="page-heading"><div><div className="eyebrow">GOVERNANCE AND TRACEABILITY</div><h1>Audit Log</h1><p className="muted">Append-only records of authenticated business and governance actions in this workspace.</p></div><span className="status-chip active">AVAILABLE</span></div>
  {error&&<div className="form-error page-alert" role="alert">{error}</div>}
  <div className="data-panel report-filter-panel"><div className="report-filters">
   <label>Action<input value={action} onChange={e=>setAction(e.target.value)} placeholder="e.g. invoice.submitted"/></label>
   <label>Resource type<input value={resourceType} onChange={e=>setResourceType(e.target.value)} placeholder="e.g. invoice"/></label>
   <button className="button button-primary" disabled={loading} onClick={()=>load(1)}>Apply filters</button>
   <button className="button button-secondary" onClick={clear}>Clear</button>
  </div><div className="report-filter-note">{data.total} matching audit events · page {page}</div></div>
  <div className="data-panel"><div className="panel-head"><strong>Audit events</strong><span className="status-chip neutral">{data.items.length} shown</span></div>
   {loading?<div className="table-state">Loading audit history…</div>:!data.items.length?<div className="table-state">No audit events match these filters, or your role does not have audit access.</div>:
   <div className="table-wrap"><table><thead><tr><th>TIME</th><th>ACTOR</th><th>ACTION</th><th>RESOURCE</th><th>OUTCOME</th><th>REQUEST</th><th>METADATA</th></tr></thead><tbody>
    {data.items.map(x=><tr key={x.id}><td>{dateTime(x.createdAt)}</td><td>{x.actorId||"System"}</td><td><strong>{x.action}</strong></td><td>{x.resourceType}<small className="cell-sub">{x.resourceId||"—"}</small></td><td><span className="status-chip neutral">{x.outcome}</span></td><td><code>{x.requestId||"—"}</code></td><td><details><summary>View</summary><pre className="audit-metadata">{JSON.stringify(x.metadata,null,2)}</pre></details></td></tr>)}
   </tbody></table></div>}
   <div className="panel-foot"><span>Showing {data.items.length} of {data.total} events</span><div className="report-pagination"><button className="button button-secondary button-small" disabled={loading||page<=1} onClick={()=>load(page-1)}>Previous</button><button className="button button-secondary button-small" disabled={loading||page*50>=data.total} onClick={()=>load(page+1)}>Next</button></div></div>
  </div>
  <div className="report-disclaimer"><strong>Append-only history</strong><p>Business source records and audit events are not edited in place through this interface. The audit view is read-only and limited to roles with audit.read permission.</p></div>
 </section>;
}
