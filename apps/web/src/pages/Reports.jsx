import { useEffect, useState } from "react";
import { api } from "../api.js";
import { useAuth } from "../auth.jsx";

const empty={items:[],total:0};
const reportTypes=[
 {value:"workspace_summary",label:"Workspace summary",description:"Finance, customer growth and operations across the workspace."},
 {value:"finance_summary",label:"Finance summary",description:"Saved Cost Intelligence runs, activity status and costs by currency."},
 {value:"growth_summary",label:"Growth summary",description:"Campaigns, acquisition events, spend and saved growth metrics."},
 {value:"operations_summary",label:"Operations summary",description:"Operational event volumes and exception status/severity."}
];
const dateTime=value=>value?new Date(value).toLocaleString():"—";
const title=value=>String(value).replaceAll("_"," ").replace(/\b\w/g,c=>c.toUpperCase());

function DataTable({rows}){
 if(!Array.isArray(rows)||!rows.length)return <div className="table-state">No source records match this report.</div>;
 const keys=Object.keys(rows[0]);
 return <div className="table-wrap"><table><thead><tr>{keys.map(key=><th key={key}>{title(key)}</th>)}</tr></thead><tbody>{rows.map((row,index)=><tr key={row.id||row.currency||row.status||row.event_type||index}>{keys.map(key=><td key={key}>{typeof row[key]==="object"?JSON.stringify(row[key]):row[key]===null?"—":String(row[key])}</td>)}</tr>)}</tbody></table></div>;
}
function Section({name,value}){
 if(value===null||value===undefined)return null;
 if(Array.isArray(value))return <div className="report-section"><h3>{title(name)}</h3><DataTable rows={value}/></div>;
 if(typeof value==="object")return <div className="report-section"><h3>{title(name)}</h3><div className="report-subsections">{Object.entries(value).map(([key,item])=><Section key={key} name={key} value={item}/>)}</div></div>;
 return <div className="report-value"><small>{title(name)}</small><strong>{String(value)}</strong></div>;
}

export default function Reports(){
 const {session}=useAuth();
 const canRead=["tenant_owner","platform_admin","finance_admin","finance_reviewer","operations_manager","analyst","auditor","viewer"].includes(session?.tenant?.role);
 const canWrite=["tenant_owner","platform_admin","finance_admin","operations_manager"].includes(session?.tenant?.role);
 const [runs,setRuns]=useState(empty);
 const [reportType,setReportType]=useState("workspace_summary");
 const [name,setName]=useState("Workspace performance snapshot");
 const [from,setFrom]=useState("");
 const [to,setTo]=useState("");
 const [selected,setSelected]=useState(null);
 const [loading,setLoading]=useState(true);
 const [generating,setGenerating]=useState(false);
 const [error,setError]=useState("");
 const [notice,setNotice]=useState("");

 async function load(){
  if(!canRead){setLoading(false);return;}
  setLoading(true);setError("");
  try{setRuns(await api("/reports/runs?page=1&limit=50"));}
  catch(err){setError(err.message);}
  finally{setLoading(false);}
 }
 useEffect(()=>{load();},[]);

 async function generate(event){
  event.preventDefault();setGenerating(true);setError("");setNotice("");
  try{
   const result=await api("/reports/runs",{method:"POST",body:JSON.stringify({
    reportType,name,from:from?new Date(from+"T00:00:00").toISOString():undefined,
    to:to?new Date(to+"T23:59:59.999").toISOString():undefined
   })});
   setSelected(result);setNotice("Report generated and saved as an immutable snapshot.");await load();
  }catch(err){setError(err.message);}
  finally{setGenerating(false);}
 }
 async function openRun(id){
  setError("");
  try{setSelected(await api("/reports/runs/"+id));}
  catch(err){setError(err.message);}
 }
 const results=selected?.results||{};
 const lineage=selected?.source_lineage||selected?.sourceLineage||{};

 return <section className="page-section">
  <div className="page-heading">
   <div><div className="eyebrow">EVIDENCE-BASED BUSINESS REPORTING</div><h1>Reports</h1><p className="muted">Generate saved snapshots from verified finance, growth and operations records.</p></div>
   <button className="button button-secondary" onClick={load}>↻ Refresh history</button>
  </div>
  <div className="module-summary">
   <div><span className="summary-label">SAVED REPORTS</span><strong>{loading?"—":runs.total}</strong><small>Tenant-scoped snapshots</small></div>
   <div><span className="summary-label">LATEST REPORT</span><strong>{runs.items[0]?.report_type?title(runs.items[0].report_type):"NONE"}</strong><small>{runs.items[0]?dateTime(runs.items[0].created_at):"No report generated"}</small></div>
   <div><span className="summary-label">REPORT MODEL</span><strong>SNAPSHOT</strong><small>Versioned source lineage</small></div>
  </div>
  {error&&<div className="form-error page-alert" role="alert">{error}</div>}
  {notice&&<div className="success-message page-alert" role="status">{notice}</div>}
  {!canRead&&<div className="notice"><span className="notice-mark">i</span><div><strong>Report access required</strong><p>Your workspace role does not have permission to inspect reports.</p></div></div>}

  {canWrite&&<form className="data-panel report-builder" onSubmit={generate}>
   <div className="panel-head"><div><div className="eyebrow">NEW REPORT</div><h2>Generate a snapshot</h2><p className="muted">Select domains and an optional creation-time window.</p></div><span className="status-chip neutral">READ-ONLY SOURCES</span></div>
   <div className="report-builder-body">
    <label>Report type<select value={reportType} onChange={e=>{setReportType(e.target.value);setName(title(e.target.value)+" report");}}>{reportTypes.map(item=><option key={item.value} value={item.value}>{item.label}</option>)}</select><small>{reportTypes.find(item=>item.value===reportType)?.description}</small></label>
    <label>Report name<input required minLength={2} maxLength={180} value={name} onChange={e=>setName(e.target.value)}/></label>
    <label>Created from (optional)<input type="date" value={from} onChange={e=>setFrom(e.target.value)}/></label>
    <label>Created to (optional)<input type="date" value={to} onChange={e=>setTo(e.target.value)}/></label>
    <div className="report-builder-actions"><span className="muted">Filters apply to source metric/event record creation times where supported.</span><button className="button button-primary" disabled={generating}>{generating?"Generating…":"Generate and save report"}</button></div>
   </div>
  </form>}

  {selected&&<div className="data-panel report-result">
   <div className="panel-head"><div><div className="eyebrow">SAVED REPORT · {selected.formulaVersion||selected.formula_version}</div><h2>{selected.name}</h2><p className="muted">{title(selected.reportType||selected.report_type)} · {dateTime(selected.createdAt||selected.created_at)}</p></div><span className="status-chip active">SNAPSHOT SAVED</span></div>
   <div className="report-result-body">
    {Object.entries(results).map(([key,value])=><Section key={key} name={key} value={value}/>)}
    <details className="ops-evidence"><summary>Report parameters and source lineage</summary><pre>{JSON.stringify({parameters:selected.parameters||selected.parameters,sourceLineage:lineage,formulaVersion:selected.formulaVersion||selected.formula_version},null,2)}</pre></details>
   </div>
   <div className="panel-foot"><span>Immutable report snapshot · Explicit source IDs</span><span>Currency domains remain separate · No FX</span></div>
  </div>}

  <div className="data-panel report-history">
   <div className="panel-head"><div><div className="eyebrow">SAVED HISTORY</div><h2>Recent reports</h2></div><span className="status-chip neutral">TENANT SCOPED</span></div>
   <div className="table-wrap"><table><thead><tr><th>CREATED</th><th>REPORT</th><th>NAME</th><th>FORMULA</th><th></th></tr></thead><tbody>
    {runs.items.map(item=><tr key={item.id}><td>{dateTime(item.created_at)}</td><td>{title(item.report_type)}</td><td><strong>{item.name}</strong></td><td>{item.formula_version}</td><td><button className="table-action" onClick={()=>openRun(item.id)}>View</button></td></tr>)}
   </tbody></table>{!runs.items.length&&!loading&&<div className="table-state">No reports have been generated yet.</div>}{loading&&<div className="table-state">Loading report history…</div>}</div>
   <div className="panel-foot"><span>Source data are not changed by report generation</span><span>{runs.total} report(s)</span></div>
  </div>
  <div className="notice"><span className="notice-mark">i</span><div><strong>Report interpretation</strong><p>Reports are point-in-time snapshots of records available in this workspace. They do not establish causality, verified savings or completeness of external systems. Currency totals are grouped separately and no foreign exchange conversion is applied.</p></div></div>
 </section>;
}
