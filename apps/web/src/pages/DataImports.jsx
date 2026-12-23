import { useEffect, useMemo, useRef, useState } from "react";
import { api } from "../api.js";
const dateTime=v=>v?new Date(v).toLocaleString():"—";
const label=s=>({ready:"READY TO COMMIT",needs_review:"NEEDS REVIEW",committed:"COMMITTED",valid:"VALID",invalid:"INVALID"}[s]||String(s||"UNKNOWN").toUpperCase());
function downloadTemplate(template){
 if(!template?.exampleCsv)return;
 const blob=new Blob([template.exampleCsv],{type:"text/csv;charset=utf-8"});
 const url=URL.createObjectURL(blob);
 const anchor=document.createElement("a");
 anchor.href=url;
 anchor.download="marginos-"+template.id+"-template.csv";
 document.body.appendChild(anchor);
 anchor.click();
 anchor.remove();
 URL.revokeObjectURL(url);
}
function Chip({status}){return <span className={"status-chip "+(status==="committed"?"active":status==="ready"||status==="valid"?"neutral":"planned")}>{label(status)}</span>}
function BatchStats({batch}){return <div className="import-batch-stats">{[["Total rows",batch.rowCount],["Valid rows",batch.validRowCount],["Invalid rows",batch.invalidRowCount],["Committed",batch.committedRowCount],["Existing duplicates",batch.duplicateRowCount]].map(([k,v])=><div key={k}><small>{k}</small><strong>{v}</strong></div>)}</div>}
function Details({batch,onCommit,committing,canImport,onRefresh}){
 if(!batch)return <div className="import-empty-detail"><div className="copilot-empty-icon">⇧</div><h2>Select a staged import</h2><p>Upload a supported CSV to preview its rows, or choose a previous batch to inspect validation and commit history.</p></div>;
 return <div className="import-detail">
  <div className="import-detail-heading"><div><div className="eyebrow">STAGED SOURCE FILE</div><h2>{batch.fileName}</h2><p>{batch.sourceType.replaceAll("_"," ")} · {dateTime(batch.createdAt)}</p></div><Chip status={batch.status}/></div>
  {batch.duplicateUpload&&<div className="import-notice">This file was already staged. MarginOS reused the original batch instead of creating a second copy.</div>}
  <BatchStats batch={batch}/><div className="import-integrity-row"><span>SHA-256 content hash</span><code>{batch.contentHash}</code></div>
  {batch.committedAt&&<div className="import-integrity-row"><span>Committed at</span><strong>{dateTime(batch.committedAt)}</strong></div>}
  {batch.status==="ready"&&canImport&&<div className="import-commit-panel"><div><strong>Ready for atomic commit</strong><p>All {batch.rowCount} rows passed validation. They will be written in one transaction; if any domain rule or reference fails, every row will roll back.</p></div><button className="button button-primary" type="button" disabled={committing} onClick={onCommit}>{committing?"Committing…":"Commit all rows"}</button></div>}
  {batch.status==="needs_review"&&<div className="import-warning">This batch contains invalid rows. No rows can be committed. Correct the source CSV and stage a new file.</div>}
  {batch.status==="committed"&&<div className="import-success">The batch is committed and immutable. The original preview and target record IDs are retained for traceability.</div>}
  <div className="import-preview-head"><div><div className="eyebrow">ROW-LEVEL VALIDATION</div><h3>CSV preview</h3></div><span>{batch.rows.length} rows</span></div>
  <div className="table-wrap import-preview-wrap"><table className="import-preview-table"><thead><tr><th>Row</th><th>Status</th>{batch.headerFields.map(h=><th key={h}>{h}</th>)}<th>Validation / target record</th></tr></thead>
   <tbody>{batch.rows.map(row=><tr key={row.id}><td className="import-row-number">{row.rowNumber}</td><td><Chip status={row.status}/></td>
    {batch.headerFields.map(h=><td key={h}>{row.rawData?.[h]===""?"—":String(row.rawData?.[h]??"—")}</td>)}
    <td className="import-errors">{row.errors?.length?row.errors.map((e,i)=><div key={i}><strong>{e.field||e.code}</strong>: {e.message}</div>):row.targetRecordId?<code>{row.targetRecordId}</code>:"No validation errors"}</td>
   </tr>)}</tbody></table></div>
  <div className="import-detail-foot"><button className="button button-secondary" type="button" onClick={onRefresh}>Refresh batch</button><span>Source records are written only after the explicit commit action.</span></div>
 </div>;
}
export default function DataImports(){
 const [templates,setTemplates]=useState([]),[batches,setBatches]=useState([]),[selected,setSelected]=useState(null);
 const [sourceType,setSourceType]=useState(""),[file,setFile]=useState(null),fileInputRef=useRef(null);
 const [loading,setLoading]=useState(true),[staging,setStaging]=useState(false),[committing,setCommitting]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState("");
 const writable=useMemo(()=>templates.filter(x=>x.canImport),[templates]),template=templates.find(x=>x.id===sourceType);
 const canStage=Boolean(template?.canImport),selectedSource=templates.find(x=>x.id===selected?.sourceType),canCommit=Boolean(selectedSource?.canImport);
 async function loadBatch(id){const detail=await api("/imports/batches/"+id);setSelected(detail);return detail;}
 async function refresh(preferredId=null){
  setLoading(true);setError("");
  try{
   const [caps,history]=await Promise.all([api("/imports/capabilities"),api("/imports/batches?page=1&limit=50")]);
   setTemplates(caps.templates||[]);setBatches(history.items||[]);
   const writableTypes=(caps.templates||[]).filter(x=>x.canImport);
   setSourceType(current=>current||writableTypes[0]?.id||(caps.templates||[]).find(x=>x.canRead)?.id||"");
   const id=preferredId||selected?.id||history.items?.[0]?.id;
   if(id)await loadBatch(id);else setSelected(null);
  }catch(e){setError(e.message);}finally{setLoading(false);}
 }
 useEffect(()=>{refresh();},[]);
 async function stage(event){
  event.preventDefault();if(!file||!sourceType||!canStage)return;
  setStaging(true);setError("");setNotice("");
  try{
   const result=await api("/imports/batches",{method:"POST",body:JSON.stringify({sourceType,fileName:file.name,csvText:await file.text()})});
   setNotice(result.duplicateUpload?"This exact file was already staged; its original batch preview is open.":"CSV staged. Review every row before committing.");
   setFile(null);if(fileInputRef.current)fileInputRef.current.value="";
   await refresh(result.id);
  }catch(e){setError(e.message);}finally{setStaging(false);}
 }
 async function commit(){
  if(!selected||selected.status!=="ready"||!canCommit||committing)return;
  setCommitting(true);setError("");setNotice("");
  try{
   const result=await api("/imports/batches/"+selected.id+"/commit",{method:"POST",body:JSON.stringify({})});
   setNotice(result.alreadyCommitted?"This batch was already committed.":result.duplicateRowCount
    ?"Batch committed. "+result.duplicateRowCount+" source row(s) were idempotent replays; no duplicate records were created."
    :"All "+result.committedRowCount+" rows were committed successfully.");
   await refresh(selected.id);
  }catch(e){setError(e.message+" The batch transaction was rolled back; inspect the source references and stage a corrected file.");await refresh(selected.id);}
  finally{setCommitting(false);}
 }
 return <section className="page-section">
  <div className="page-heading import-heading"><div><div className="eyebrow">STAGED DATA INGESTION</div><h1>Data Imports</h1><p className="muted">Validate source files before they enter MarginOS. Nothing is written to operating ledgers until you explicitly commit a complete batch.</p></div><span className="status-chip neutral">STAGED WORKFLOW</span></div>
  {error&&<div className="form-error page-alert" role="alert">{error}</div>}{notice&&<div className="success-message page-alert" role="status">{notice}</div>}
  <div className="import-policy"><div className="import-policy-icon">⇧</div><div><strong>Preview first. Commit atomically.</strong><p>CSV rows are staged in a tenant-scoped review area. A domain validation failure during commit rolls back every row. Existing source identifiers follow each domain service's idempotency rules.</p></div><div className="import-limits"><span>500 rows max</span><span>1.5 MB max</span><span>4,000 chars / cell</span></div></div>
  <div className="import-workspace">
   <section className="data-panel import-upload-panel"><div className="panel-head"><strong>Stage a CSV file</strong><span className="status-chip neutral">{writable.length} writable source types</span></div>
    {writable.length?<form className="import-upload-form" onSubmit={stage}>
     <label>Source type<select value={sourceType} onChange={e=>setSourceType(e.target.value)}>{writable.map(x=><option key={x.id} value={x.id}>{x.title}</option>)}</select></label>
     {template&&<div className="import-template-description">{template.description}</div>}
     {sourceType.startsWith("spend_")&&<div className="import-sequence-note"><strong>Import dependency order</strong><span>Vendor → Purchase Order → Goods Receipt → Supplier Invoice. Commit each earlier batch before staging the next file. Invoice reconciliation is a separate action after all source records are committed.</span></div>}
     <label className="import-file-picker">CSV file<input ref={fileInputRef} type="file" accept=".csv,text/csv" onChange={e=>setFile(e.target.files?.[0]||null)}/></label>
     {file&&<div className="import-selected-file"><strong>{file.name}</strong><span>{(file.size/1024).toFixed(1)} KB</span></div>}
     <div className="import-column-contract"><strong>Required columns</strong><p>{template?.requiredColumns.join(", ")}</p><strong>Optional columns</strong><p>{template?.optionalColumns.length?template.optionalColumns.join(", "):"None"}</p>{template?.exampleCsv&&<button className="button button-secondary button-small" type="button" onClick={()=>downloadTemplate(template)}>Download example CSV</button>}</div>
     <button className="button button-primary" type="submit" disabled={!file||staging||!canStage}>{staging?"Staging and validating…":"Stage and validate CSV"}</button>
    </form>:<div className="import-readonly-note">Your workspace role can inspect batches for its readable domains, but cannot stage or commit these source types.</div>}
    <div className="import-source-types"><div className="eyebrow">SUPPORTED CSV TYPES</div>{templates.filter(x=>x.canRead||x.canImport).map(x=><div className="import-source-item" key={x.id}><span className="import-source-dot"/><div><strong>{x.title}</strong><small>{x.id} · {x.canImport?"Import enabled":"Read-only"}</small></div></div>)}</div>
   </section>
   <section className="data-panel import-history-panel"><div className="panel-head"><strong>Import history</strong><span className="status-chip neutral">{batches.length} batches</span></div>
    {loading?<div className="table-state">Loading import history…</div>:!batches.length?<div className="table-state">No import batches are staged for your readable domains.</div>:<div className="import-history-list">{batches.map(batch=><button type="button" key={batch.id} className={"import-history-item"+(selected?.id===batch.id?" selected":"")} onClick={async()=>{setError("");try{await loadBatch(batch.id);}catch(e){setError(e.message);}}}>
     <span className="import-history-title">{batch.fileName}</span><small>{batch.sourceType.replaceAll("_"," ")} · {dateTime(batch.createdAt)}</small><span className="import-history-meta"><Chip status={batch.status}/><span>{batch.rowCount} rows · {batch.invalidRowCount} invalid</span></span>
    </button>)}</div>}
   </section>
  </div>
  <section className="data-panel import-preview-panel"><div className="panel-head"><strong>Batch preview and commit</strong>{selected&&<Chip status={selected.status}/>}</div><Details batch={selected} onCommit={commit} committing={committing} canImport={canCommit} onRefresh={()=>selected&&refresh(selected.id)}/></section>
 </section>;
}
