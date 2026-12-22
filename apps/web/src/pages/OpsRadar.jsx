import {useEffect,useState} from "react";
import {api} from "../api.js";
import {useAuth} from "../auth.jsx";

const entities=["order","delivery_task","pickup_task","service_task","vehicle","trip","vendor","warehouse","worker","customer"];
const types=["TASK_FAILED","DELIVERY_FAILED","PICKUP_FAILED","SERVICE_FAILED","SLA_BREACHED","TASK_DELAYED","TASK_COMPLETED","TASK_DISPATCHED","VEHICLE_IDLE","OUT_OF_STOCK","TASK_CANCELLED"];
const localNow=()=>{
  const date=new Date();
  date.setMinutes(date.getMinutes()-date.getTimezoneOffset());
  return date.toISOString().slice(0,16);
};
const freshDraft=()=>({
  entityType:"delivery_task",entityId:"",eventType:"TASK_FAILED",eventTimestamp:localNow(),
  sourceSystem:"manual-operations",sourceEventId:"event-"+crypto.randomUUID(),
  sourceRecordId:"record-"+crypto.randomUUID(),correlationId:"",
  attributes:'{"customerImpact":true,"financialExposure":"1200.00","currency":"INR","reason":"vehicle_breakdown"}'
});

export default function OpsRadar(){
  const {session}=useAuth();
  const canWrite=["tenant_owner","platform_admin","operations_manager"].includes(session?.tenant?.role);
  const [tab,setTab]=useState("exceptions");
  const [status,setStatus]=useState("open");
  const [events,setEvents]=useState({items:[],total:0});
  const [exceptions,setExceptions]=useState({items:[],total:0});
  const [draft,setDraft]=useState(freshDraft);
  const [details,setDetails]=useState({});
  const [notes,setNotes]=useState({});
  const [formOpen,setFormOpen]=useState(false);
  const [loading,setLoading]=useState(true);
  const [saving,setSaving]=useState(false);
  const [busyId,setBusyId]=useState(null);
  const [error,setError]=useState("");
  const [message,setMessage]=useState("");

  async function load(){
    setLoading(true);setError("");
    try{
      const [eventResult,exceptionResult]=await Promise.all([
        api("/operations/events?page=1&limit=100"),
        api("/operations/exceptions?status="+encodeURIComponent(status)+"&page=1&limit=100")
      ]);
      setEvents(eventResult);setExceptions(exceptionResult);
    }catch(err){setError(err.message);}
    finally{setLoading(false);}
  }
  useEffect(()=>{load();},[status]);

  async function ingest(event){
    event.preventDefault();setSaving(true);setError("");setMessage("");
    try{
      let attributes;
      try{attributes=JSON.parse(draft.attributes||"{}");}
      catch{throw new Error("Attributes must be valid JSON.");}
      if(!attributes||Array.isArray(attributes)||typeof attributes!=="object")throw new Error("Attributes must be a JSON object.");
      const result=await api("/operations/events",{method:"POST",body:JSON.stringify({
        ...draft,eventTimestamp:new Date(draft.eventTimestamp).toISOString(),
        correlationId:draft.correlationId||null,attributes
      })});
      setMessage(result.duplicate?"Duplicate source event recognised; the stored event was reused.":"Event ingested. Findings are deterministic review flags, not proof of root cause.");
      setDraft(freshDraft());setFormOpen(false);await load();
    }catch(err){setError(err.message);}
    finally{setSaving(false);}
  }

  async function loadDetail(id){
    setBusyId(id);setError("");
    try{
      const detail=await api("/operations/exceptions/"+id);
      setDetails(current=>({...current,[id]:detail}));
    }catch(err){setError(err.message);}
    finally{setBusyId(null);}
  }

  async function resolve(id,resolution){
    setBusyId(id);setError("");setMessage("");
    try{
      await api("/operations/exceptions/"+id+"/resolve",{method:"POST",body:JSON.stringify({
        resolution,resolutionNote:notes[id]||""
      })});
      setMessage("Reviewer disposition recorded in the audit history.");
      await load();
      await loadDetail(id);
    }catch(err){setError(err.message);}
    finally{setBusyId(null);}
  }

  return <section className="page-section">
    <div className="page-heading">
      <div><div className="eyebrow">OPERATIONAL EVENT INTELLIGENCE</div><h1>OpsRadar</h1><p className="muted">Normalize operational events, correlate failures and prioritize review with source evidence.</p></div>
      <div className="heading-actions"><span className="status-chip active">API CONNECTED</span>{canWrite&&<button className="button button-primary" onClick={()=>{setDraft(freshDraft());setFormOpen(value=>!value);}}>+ Ingest event</button>}</div>
    </div>
    <div className="module-summary">
      <div><span className="summary-label">SOURCE EVENTS</span><strong>{loading?"—":events.total}</strong><small>Append-only event records</small></div>
      <div><span className="summary-label">EXCEPTIONS IN VIEW</span><strong>{loading?"—":exceptions.total}</strong><small>Filtered by {status.replaceAll("_"," ")}</small></div>
      <div><span className="summary-label">PRIORITISATION</span><strong>Explainable</strong><small>Severity · impact · repetition</small></div>
    </div>
    {error&&<div className="form-error page-alert" role="alert">{error}</div>}
    {message&&<div className="success-message page-alert" role="status">{message}</div>}

    {formOpen&&canWrite&&<form className="inline-form ops-form" onSubmit={ingest}>
      <div className="inline-form-title"><div><strong>Ingest normalized event</strong><small>Use source identifiers from an authorised operational system.</small></div><button type="button" className="icon-button" onClick={()=>setFormOpen(false)} aria-label="Close form">×</button></div>
      <label>Entity type<select value={draft.entityType} onChange={e=>setDraft({...draft,entityType:e.target.value})}>{entities.map(item=><option key={item}>{item}</option>)}</select></label>
      <label>Entity ID<input required maxLength={160} value={draft.entityId} onChange={e=>setDraft({...draft,entityId:e.target.value})}/></label>
      <label>Event type<select value={draft.eventType} onChange={e=>setDraft({...draft,eventType:e.target.value})}>{types.map(item=><option key={item}>{item}</option>)}</select></label>
      <label>Event time<input type="datetime-local" required value={draft.eventTimestamp} onChange={e=>setDraft({...draft,eventTimestamp:e.target.value})}/></label>
      <label>Source system<input required maxLength={80} value={draft.sourceSystem} onChange={e=>setDraft({...draft,sourceSystem:e.target.value})}/></label>
      <label>Source event ID<input required maxLength={160} value={draft.sourceEventId} onChange={e=>setDraft({...draft,sourceEventId:e.target.value})}/></label>
      <label>Source record ID<input required maxLength={160} value={draft.sourceRecordId} onChange={e=>setDraft({...draft,sourceRecordId:e.target.value})}/></label>
      <label>Correlation ID<input maxLength={160} value={draft.correlationId} onChange={e=>setDraft({...draft,correlationId:e.target.value})}/></label>
      <label className="ops-json-field">Attributes JSON<textarea rows={4} value={draft.attributes} onChange={e=>setDraft({...draft,attributes:e.target.value})} spellCheck="false"/></label>
      <button className="button button-primary" disabled={saving||!draft.entityId.trim()}>{saving?"Ingesting…":"Save source event"}</button>
    </form>}

    <div className="data-panel">
      <div className="panel-head">
        <div className="tab-list" role="tablist" aria-label="OpsRadar views">
          <button className={"tab-button "+(tab==="exceptions"?"selected":"")} role="tab" aria-selected={tab==="exceptions"} onClick={()=>setTab("exceptions")}>Exceptions</button>
          <button className={"tab-button "+(tab==="events"?"selected":"")} role="tab" aria-selected={tab==="events"} onClick={()=>setTab("events")}>Event stream</button>
        </div>
        <div className="ops-actions">{tab==="exceptions"&&<select aria-label="Exception status" value={status} onChange={e=>setStatus(e.target.value)}><option value="open">Open</option><option value="resolved">Resolved</option><option value="accepted_risk">Accepted risk</option><option value="all">All statuses</option></select>}<button className="button button-secondary button-small" onClick={load}>↻ Refresh</button></div>
      </div>
      {loading?<div className="table-state">Loading operational records…</div>
      :tab==="events"?(events.items.length===0?<div className="empty-state"><div className="empty-icon">⌁</div><h3>No source events yet</h3><p>Ingest a normalized event to build the operational evidence timeline.</p></div>
      :<div className="table-wrap"><table><thead><tr><th>EVENT</th><th>ENTITY</th><th>SOURCE</th><th>EVENT TIME</th><th>INGESTED</th><th>CORRELATION</th></tr></thead><tbody>
        {events.items.map(item=><tr key={item.id}><td><strong>{item.event_type.replaceAll("_"," ")}</strong><small className="cell-sub">{item.source_event_id}</small></td><td>{item.entity_type} · {item.entity_id}</td><td>{item.source_system}</td><td>{new Date(item.event_timestamp).toLocaleString()}</td><td>{new Date(item.ingested_at).toLocaleString()}</td><td>{item.correlation_id||"—"}</td></tr>)}
      </tbody></table></div>)
      :exceptions.items.length===0?<div className="empty-state"><div className="empty-icon">⌖</div><h3>No {status==="open"?"open ":""}exceptions</h3><p>Findings appear when a source event meets a deterministic detection rule.</p></div>
      :<div className="ops-exception-list">{exceptions.items.map(item=><article className="ops-exception" key={item.id}>
        <div className="ops-exception-head"><div><div className="ops-entity">{item.entity_type} · {item.entity_id}</div><h3>{item.code.replaceAll("_"," ")}</h3><p>{item.recommendation}</p></div><div className="ops-score"><small>PRIORITY</small><strong>{item.priority_score}</strong><span className={"status-chip "+(item.severity==="critical"?"warning":"neutral")}>{item.severity}</span></div></div>
        <div className="ops-meta"><span>{item.event_type.replaceAll("_"," ")}</span><span>{item.source_system}</span><span>{new Date(item.event_timestamp).toLocaleString()}</span><span className="status-chip neutral">{item.status.replaceAll("_"," ")}</span></div>
        <button className="table-action" disabled={busyId===item.id} onClick={()=>loadDetail(item.id)}>{busyId===item.id?"Loading…":details[item.id]?"Refresh evidence":"Load source evidence"}</button>
        {details[item.id]&&<details open className="ops-evidence"><summary>Source event and correlated evidence</summary><pre>{JSON.stringify({
          eventType:details[item.id].event_type,
          sourceRecordId:details[item.id].source_record_id,
          attributes:details[item.id].event_attributes,
          evidence:details[item.id].evidence,
          scoreFactors:details[item.id].score_factors
        },null,2)}</pre></details>}
        {canWrite&&item.status==="open"&&<div className="ops-resolution">
          <textarea rows={2} minLength={8} maxLength={2000} placeholder="Record the evidence reviewed and corrective action." value={notes[item.id]||""} onChange={e=>setNotes({...notes,[item.id]:e.target.value})}/>
          <div><button className="button button-secondary button-small" disabled={busyId===item.id||(notes[item.id]||"").trim().length<8} onClick={()=>resolve(item.id,"accepted_risk")}>Accept risk</button><button className="button button-primary button-small" disabled={busyId===item.id||(notes[item.id]||"").trim().length<8} onClick={()=>resolve(item.id,"resolved")}>Mark resolved</button></div>
        </div>}
      </article>)}</div>}
      <div className="panel-foot"><span>Tenant-scoped · Event time differs from ingestion time</span><span>Append-only evidence</span></div>
    </div>
    <div className="notice"><span className="notice-mark">i</span><div><strong>Decision boundary</strong><p>Priority scores are review rankings, not failure probabilities. A rule finding does not prove root cause. OpsRadar does not change dispatch, inventory, staffing or payments.</p></div></div>
  </section>;
}
