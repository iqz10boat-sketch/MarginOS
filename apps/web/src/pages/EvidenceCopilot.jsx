import { useState } from "react";
import { api } from "../api.js";
import { useAuth } from "../auth.jsx";

const suggestions=[
 "Show open operational exceptions",
 "Show recent growth CAC and payback metrics",
 "Find cost per completed activity metrics",
 "Show saved what-if scenarios",
 "Show recent workspace reports"
];
const dateTime=value=>value?new Date(value).toLocaleString():"—";
const heading=value=>String(value).replaceAll("_"," ").replace(/\b\w/g,c=>c.toUpperCase());
const routes={
 operational_exception:"/opsradar",
 growth_metric_run:"/growth-payback",
 cost_metric_run:"/cost-intelligence",
 scenario_run:"/scenario-lab",
 report_run:"/reports"
};

function EvidenceRows({rows}){
 if(!rows?.length)return <div className="empty-state"><div className="empty-icon">⌕</div><h3>No matching evidence</h3><p>No records were found for the supported query in this workspace.</p></div>;
 const keys=Object.keys(rows[0]).filter(key=>!["assumptions"].includes(key));
 return <div className="table-wrap"><table><thead><tr>{keys.map(key=><th key={key}>{heading(key)}</th>)}</tr></thead><tbody>{rows.map((row,index)=><tr key={row.id||index}>{keys.map(key=><td key={key}>{row[key]===null?"—":typeof row[key]==="object"?JSON.stringify(row[key]):String(row[key])}</td>)}</tr>)}</tbody></table></div>;
}

export default function EvidenceCopilot(){
 const {session}=useAuth();
 const canRead=["tenant_owner","platform_admin","finance_admin","finance_reviewer","operations_manager","analyst","auditor","viewer"].includes(session?.tenant?.role);
 const [question,setQuestion]=useState(suggestions[0]);
 const [currency,setCurrency]=useState("");
 const [severity,setSeverity]=useState("");
 const [limit,setLimit]=useState(25);
 const [answer,setAnswer]=useState(null);
 const [loading,setLoading]=useState(false);
 const [error,setError]=useState("");

 async function ask(event){
  event.preventDefault();setLoading(true);setError("");setAnswer(null);
  try{
   const result=await api("/copilot/query",{method:"POST",body:JSON.stringify({
    question,currency:currency||undefined,severity:severity||undefined,limit
   })});
   setAnswer(result);
  }catch(err){setError(err.message);}
  finally{setLoading(false);}
 }
 const rows=answer?.results||[];
 const citations=answer?.citations||[];

 return <section className="page-section">
  <div className="page-heading">
   <div><div className="eyebrow">CONTROLLED EVIDENCE QUERY</div><h1>Evidence Copilot</h1><p className="muted">Ask supported questions over tenant-authorised MarginOS records and inspect the evidence behind each answer.</p></div>
   <span className="status-chip neutral">READ ONLY</span>
  </div>
  {!canRead&&<div className="notice"><span className="notice-mark">i</span><div><strong>Evidence access required</strong><p>Your workspace role does not have permission to query evidence.</p></div></div>}
  {canRead&&<>
   <div className="module-summary">
    <div><span className="summary-label">QUERY MODEL</span><strong>FIXED REGISTRY</strong><small>Allow-listed read-only tools</small></div>
    <div><span className="summary-label">WRITE ACCESS</span><strong>NONE</strong><small>Queries do not modify source data</small></div>
    <div><span className="summary-label">EVIDENCE</span><strong>TRACEABLE</strong><small>Source record IDs returned</small></div>
   </div>

   <form className="data-panel copilot-query" onSubmit={ask}>
    <div className="panel-head"><div><div className="eyebrow">ASK ABOUT YOUR WORKSPACE</div><h2>What would you like to inspect?</h2><p className="muted">Use one of the supported query types. The question is routed deterministically to a fixed query.</p></div></div>
    <div className="copilot-query-body">
     <label>Question<textarea rows={3} maxLength={500} required value={question} onChange={event=>setQuestion(event.target.value)} placeholder="Ask about open exceptions, CAC, unit cost, scenarios or saved reports"/></label>
     <div className="copilot-filter-grid">
      <label>Currency filter (optional)<select value={currency} onChange={event=>setCurrency(event.target.value)}><option value="">All currencies</option>{["INR","USD","EUR","GBP"].map(item=><option key={item}>{item}</option>)}</select></label>
      <label>Exception severity<select value={severity} onChange={event=>setSeverity(event.target.value)}><option value="">All severities</option>{["low","medium","high","critical"].map(item=><option key={item}>{item}</option>)}</select></label>
      <label>Maximum records<select value={limit} onChange={event=>setLimit(Number(event.target.value))}>{[10,25,50,100].map(item=><option key={item} value={item}>{item}</option>)}</select></label>
     </div>
     <div className="copilot-suggestions"><small>SUPPORTED QUESTIONS</small><div>{suggestions.map(item=><button key={item} type="button" className="button button-secondary button-small" onClick={()=>setQuestion(item)}>{item}</button>)}</div></div>
     <div className="copilot-query-footer"><span className="muted">Unsupported questions are rejected rather than translated into arbitrary SQL.</span><button className="button button-primary" disabled={loading}>{loading?"Inspecting evidence…":"Ask and inspect evidence"}</button></div>
    </div>
   </form>

   {error&&<div className="form-error page-alert" role="alert">{error}</div>}
   {answer&&<div className="data-panel copilot-answer">
    <div className="panel-head"><div><div className="eyebrow">EVIDENCE RESPONSE · {answer.tool}</div><h2>{answer.label}</h2><p className="muted">Question: {answer.question}</p></div><span className="status-chip active">{rows.length} RECORD(S)</span></div>
    <div className="copilot-answer-body">
     <div className="copilot-summary"><strong>Evidence summary</strong><p>{answer.summary}</p></div>
     <div className="report-section"><h3>Query results</h3><EvidenceRows rows={rows}/></div>
     <div className="report-section"><h3>Source citations</h3>
      {!citations.length?<p className="muted">No source record IDs were returned.</p>:
       <div className="copilot-citations">{citations.map(item=><div key={item.id} className="copilot-citation"><div><strong>{item.label}</strong><small>{item.type} · {item.id}</small></div><a className="button button-secondary button-small" href={routes[item.type]||"/"}>Open module</a></div>)}</div>}
     </div>
     <details className="ops-evidence"><summary>Interpretation limitations</summary><ul>{answer.limitations.map((item,index)=><li key={index}>{item}</li>)}</ul></details>
    </div>
    <div className="panel-foot"><span>Tenant-scoped read · Query audited · No source mutations</span><span>Deterministic query registry</span></div>
   </div>}
   <div className="notice"><span className="notice-mark">i</span><div><strong>Current capability boundary</strong><p>This version is an evidence-query foundation, not an LLM-powered assistant. It supports a fixed set of safe queries, cites the source records and records each query in the audit log. Natural-language reasoning/model integration, broader query composition and generated narratives are not implemented yet.</p></div></div>
  </>}
 </section>;
}
