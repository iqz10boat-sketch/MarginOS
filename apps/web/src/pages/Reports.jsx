import {useEffect,useState} from "react";
import {api} from "../api.js";
const dateTime=v=>v?new Date(v).toLocaleString():"—";
const money=(v,c)=>v==null?"—":c+" "+String(v);
function csvCell(v){const s=String(v??"");return /[",\r\n]/.test(s)?'"'+s.replaceAll('"','""')+'"':s;}
function downloadCsv(filename,rows){
 if(!rows.length)return;
 const cols=Object.keys(rows[0]),body=[cols.join(","),...rows.map(r=>cols.map(c=>csvCell(r[c])).join(","))].join("\r\n");
 const url=URL.createObjectURL(new Blob(["\uFEFF"+body],{type:"text/csv;charset=utf-8"}));
 const a=document.createElement("a");a.href=url;a.download=filename;document.body.appendChild(a);a.click();a.remove();URL.revokeObjectURL(url);
}
const cards=[["Active vendors","activeVendorCount"],["Purchase orders","purchaseOrderCount"],["Goods receipts","goodsReceiptCount"],["Supplier invoices","invoiceCount"],["Reconciliations","reconciliationRunCount"],["Unreconciled invoices","unreconciledInvoiceCount"],["Open exceptions","openExceptionCount"],["Reviewed exceptions","reviewedExceptionCount"]];
export default function Reports(){
 const [data,setData]=useState(null),[loading,setLoading]=useState(true),[error,setError]=useState("");
 const [from,setFrom]=useState(""),[to,setTo]=useState("");
 async function load(pageValue=1,fromValue=from,toValue=to){
  setLoading(true);setError("");
  try{const p=new URLSearchParams({page:String(pageValue),limit:"50"});if(fromValue)p.set("from",fromValue);if(toValue)p.set("to",toValue);setData(await api("/reports/spendguard?"+p.toString()));}
  catch(e){setError(e.message);}finally{setLoading(false);}
 }
 function clear(){setFrom("");setTo("");load(1,"","");}
 function loadPage(pageValue){load(pageValue,from,to);}
 useEffect(()=>{load(1,"","");},[]);
 const rows=data?.exceptions??[];
 return <section className="page-section">
  <div className="page-heading"><div><div className="eyebrow">PILOT EVIDENCE</div><h1>SpendGuard Reports</h1><p className="muted">A reviewable summary of imported records, reconciliation outcomes and invoice exceptions.</p></div><span className="status-chip active">AVAILABLE</span></div>
  {error&&<div className="form-error page-alert" role="alert">{error}</div>}
  <div className="data-panel report-filter-panel"><div className="report-filters">
   <label>From date<input type="date" value={from} onChange={e=>setFrom(e.target.value)}/></label>
   <label>To date<input type="date" value={to} onChange={e=>setTo(e.target.value)}/></label>
   <button className="button button-primary" onClick={()=>load(1)} disabled={loading}>Apply filters</button>
   <button className="button button-secondary" onClick={clear}>Clear</button>
  </div><div className="report-filter-note">Generated {dateTime(data?.generatedAt)} · {data?.period?.from||"All dates"} to {data?.period?.to||"Present"}</div></div>
  {loading&&!data?<div className="table-state">Loading SpendGuard report…</div>:data&&<>
   <div className="report-kpi-grid">{cards.map(([label,key])=><div className="data-panel report-kpi" key={key}><small>{label}</small><strong>{data.summary?.[key]??0}</strong></div>)}</div>
   <div className="data-panel report-exposure-panel"><div className="panel-head"><div><strong>Detected exposure by currency</strong><small className="report-subtitle">Open reviewer findings only. Amounts are not combined across currencies.</small></div></div>
    {data.exposureByCurrency.length?<div className="report-currency-grid">{data.exposureByCurrency.map(x=><div className="report-currency-card" key={x.currency}><small>{x.currency} · {x.openExceptionCount} open findings</small><strong>{money(x.openDetectedExposure,x.currency)}</strong><span>{x.reviewedExceptionCount} reviewed findings · total {money(x.totalDetectedExposure,x.currency)}</span></div>)}</div>:<div className="table-state">No detected exposure in this period.</div>}
   </div>
   <div className="data-panel"><div className="panel-head"><div><strong>Invoice exception register</strong><small className="report-subtitle">{data.totalExceptions} findings · {rows.length} shown</small></div>
    <button className="button button-secondary button-small" disabled={!rows.length} onClick={()=>downloadCsv("marginos-spendguard-exceptions.csv",rows.map(({id,code,severity,expectedValue,actualValue,differenceValue,detectedExposure,currency,reviewStatus,resolutionNote,createdAt,reviewedAt,reviewDurationSeconds,invoiceNumber,invoiceDate,vendorName,purchaseOrderNumber})=>({id,code,severity,expectedValue,actualValue,differenceValue,detectedExposure,currency,reviewStatus,resolutionNote,createdAt,reviewedAt,reviewDurationSeconds,invoiceNumber,invoiceDate,vendorName,purchaseOrderNumber})))}>Download current page CSV</button>
   </div>
   {rows.length?<div className="table-wrap"><table><thead><tr><th>INVOICE</th><th>VENDOR</th><th>FINDING</th><th>EXPECTED / ACTUAL</th><th>EXPOSURE</th><th>REVIEW</th></tr></thead><tbody>{rows.map(x=><tr key={x.id}>
    <td><strong>{x.invoiceNumber}</strong><small className="cell-sub">{x.purchaseOrderNumber}</small></td><td>{x.vendorName}</td>
    <td><strong>{x.code.replaceAll("_"," ")}</strong><small className="cell-sub">{x.severity}</small></td><td>{x.expectedValue??"—"} / {x.actualValue??"—"}</td>
    <td className="amount-cell">{x.detectedExposure?money(x.detectedExposure,x.currency):"Not calculated"}</td>
    <td><span className={"status-chip "+(x.reviewStatus==="open"?"warning":"active")}>{x.reviewStatus.replaceAll("_"," ")}</span>{x.reviewDurationSeconds!=null&&<small className="cell-sub">{Math.round(x.reviewDurationSeconds/60)} min to review</small>}</td>
   </tr>)}</tbody></table></div>:<div className="table-state">No invoice exceptions were recorded for this period.</div>}
   <div className="panel-foot"><span>Page {data.page} of {data.pages} · {data.totalExceptions} total</span><div className="report-pagination"><button className="button button-secondary button-small" disabled={loading||data.page<=1} onClick={()=>loadPage(data.page-1)}>Previous</button><button className="button button-secondary button-small" disabled={loading||data.page>=data.pages} onClick={()=>loadPage(data.page+1)}>Next</button></div></div>
   </div>
   <div className="report-disclaimer"><strong>Interpretation boundary</strong><p>Detected exposure is a review signal based on source records, not a confirmed loss, fraud finding or realised recovery. Reviewer outcomes remain human decisions. Currency totals are separate; no FX conversion is performed.</p></div>
  </>}
 </section>;
}
