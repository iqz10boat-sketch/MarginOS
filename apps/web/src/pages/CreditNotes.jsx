import { useEffect, useMemo, useState } from "react";
import Decimal from "decimal.js";
import { api } from "../api.js";
import { useAuth } from "../auth.jsx";

const empty={items:[],total:0};
const dateToday=()=>new Date().toISOString().slice(0,10);
const money=value=>new Decimal(value).toDecimalPlaces(2,Decimal.ROUND_HALF_UP).toFixed(2);
const dateTime=value=>value?new Date(value).toLocaleString():"—";
const display=value=>value===null||value===undefined?"—":value;

export default function CreditNotes(){
 const {session}=useAuth();
 const canWrite=["tenant_owner","platform_admin","finance_admin","operations_manager"].includes(session?.tenant?.role);
 const [credits,setCredits]=useState(empty);
 const [invoices,setInvoices]=useState([]);
 const [invoiceId,setInvoiceId]=useState("");
 const [lineId,setLineId]=useState("");
 const [creditNumber,setCreditNumber]=useState("");
 const [creditDate,setCreditDate]=useState(dateToday());
 const [reason,setReason]=useState("");
 const [quantity,setQuantity]=useState("1.0000");
 const [selected,setSelected]=useState(null);
 const [loading,setLoading]=useState(true);
 const [saving,setSaving]=useState(false);
 const [posting,setPosting]=useState(false);
 const [error,setError]=useState("");
 const [notice,setNotice]=useState("");

 async function load(){
  setLoading(true);setError("");
  try{
   const [notes,invoiceRows]=await Promise.all([
    api("/credit-notes?page=1&limit=100"),
    api("/credit-notes/invoices?page=1&limit=100")
   ]);
   setCredits(notes);setInvoices(invoiceRows.items);
   setInvoiceId(current=>current||invoiceRows.items[0]?.id||"");
   const first=invoiceRows.items.find(item=>item.id===(invoiceId||invoiceRows.items[0]?.id));
   setLineId(current=>current||first?.lines?.[0]?.id||"");
  }catch(err){setError(err.message);}
  finally{setLoading(false);}
 }
 useEffect(()=>{load();},[]);

 const invoice=invoices.find(item=>item.id===invoiceId)||null;
 const line=invoice?.lines?.find(item=>item.id===lineId)||null;
 const remaining=useMemo(()=>{
  if(!line)return new Decimal(0);
  return Decimal.max(0,new Decimal(line.quantity).minus(line.reservedCreditQuantity||"0"));
 },[line]);
 const subtotal=line?money(new Decimal(quantity||"0").times(line.unitPrice)): "0.00";
 const tax=line?money(new Decimal(line.taxAmount).times(quantity||"0").div(line.quantity)): "0.00";
 const total=money(new Decimal(subtotal).plus(tax));

 function chooseInvoice(value){
  setInvoiceId(value);
  const found=invoices.find(item=>item.id===value);
  setLineId(found?.lines?.[0]?.id||"");
  setQuantity("1.0000");
 }
 async function createDraft(event){
  event.preventDefault();setSaving(true);setError("");setNotice("");
  try{
   if(!invoice||!line)throw new Error("Choose an invoice and invoice line.");
   if(new Decimal(quantity).lte(0)||new Decimal(quantity).gt(remaining))throw new Error("Credit quantity exceeds the remaining uncredited invoice quantity.");
   const result=await api("/credit-notes",{method:"POST",body:JSON.stringify({
    invoiceId:invoice.id,creditNumber,creditDate,reason,currency:invoice.currency,
    subtotal,taxTotal:tax,totalAmount:total,
    lines:[{invoiceLineId:line.id,description:line.description,quantity,unitPrice:line.unitPrice,taxAmount:tax}]
   })});
   setSelected(await api("/credit-notes/"+result.id));
   setNotice("Draft credit note created. It has no reconciliation effect until posted.");
   setCreditNumber("");setReason("");await load();
  }catch(err){setError(err.message);}
  finally{setSaving(false);}
 }
 async function open(id){
  setError("");
  try{setSelected(await api("/credit-notes/"+id));}
  catch(err){setError(err.message);}
 }
 async function post(){
  if(!selected||selected.status!=="draft")return;
  setPosting(true);setError("");setNotice("");
  try{
   await api("/credit-notes/"+selected.id+"/post",{method:"POST"});
   setSelected(await api("/credit-notes/"+selected.id));
   setNotice("Credit note posted. Its credited quantities will reduce future invoice reconciliation balances.");
   await load();
  }catch(err){setError(err.message);}
  finally{setPosting(false);}
 }
 async function voidDraft(){
  if(!selected||selected.status!=="draft")return;
  setPosting(true);setError("");setNotice("");
  try{
   await api("/credit-notes/"+selected.id+"/void",{method:"POST"});
   setSelected(await api("/credit-notes/"+selected.id));
   setNotice("Draft credit note voided. Its reserved quantity is released.");
   await load();
  }catch(err){setError(err.message);}
  finally{setPosting(false);}
 }

 return <section className="page-section">
  <div className="page-heading">
   <div><div className="eyebrow">INVOICE ADJUSTMENTS</div><h1>Credit Notes</h1><p className="muted">Create auditable partial or full credits against submitted invoices.</p></div>
   <button className="button button-secondary" onClick={load}>↻ Refresh</button>
  </div>
  <div className="module-summary">
   <div><span className="summary-label">CREDIT NOTES</span><strong>{loading?"—":credits.total}</strong><small>Tenant-scoped records</small></div>
   <div><span className="summary-label">DRAFTS</span><strong>{credits.items.filter(item=>item.status==="draft").length}</strong><small>Reserve quantity; no reconciliation effect</small></div>
   <div><span className="summary-label">POSTED</span><strong>{credits.items.filter(item=>item.status==="posted").length}</strong><small>Reduce future billed quantity</small></div>
  </div>
  {error&&<div className="form-error page-alert" role="alert">{error}</div>}
  {notice&&<div className="success-message page-alert" role="status">{notice}</div>}

  {canWrite&&<form className="data-panel credit-create" onSubmit={createDraft}>
   <div className="panel-head"><div><div className="eyebrow">NEW CREDIT NOTE</div><h2>Draft an invoice credit</h2><p className="muted">Credits must reference an original invoice line and cannot exceed its remaining uncredited quantity.</p></div><span className="status-chip neutral">DRAFT FIRST</span></div>
   <div className="credit-form-grid">
    <label>Original invoice<select required value={invoiceId} onChange={e=>chooseInvoice(e.target.value)}><option value="">Choose invoice</option>{invoices.map(item=><option key={item.id} value={item.id}>{item.invoice_number} · {item.currency} {item.total_amount} · {item.status}</option>)}</select></label>
    <label>Invoice line<select required value={lineId} onChange={e=>{setLineId(e.target.value);setQuantity("1.0000");}}><option value="">Choose invoice line</option>{(invoice?.lines||[]).map(item=><option key={item.id} value={item.id}>{item.description} · qty {item.quantity} · credited/reserved {item.reservedCreditQuantity}</option>)}</select></label>
    <label>Credit note number<input required maxLength={80} value={creditNumber} onChange={e=>setCreditNumber(e.target.value)} placeholder="CN-2026-001"/></label>
    <label>Credit date<input type="date" required value={creditDate} onChange={e=>setCreditDate(e.target.value)}/></label>
    <label>Credit quantity<input type="number" required min="0.0001" max={remaining.toFixed(4)} step="0.0001" value={quantity} onChange={e=>setQuantity(e.target.value)}/></label>
    <label>Reason<input required minLength={8} maxLength={1000} value={reason} onChange={e=>setReason(e.target.value)} placeholder="Describe the agreed credit reason"/></label>
   </div>
   {line&&<div className="credit-summary">
    <div><small>ORIGINAL INVOICE QTY</small><strong>{line.quantity}</strong></div>
    <div><small>ALREADY CREDITED / RESERVED</small><strong>{line.reservedCreditQuantity}</strong></div>
    <div><small>REMAINING QTY</small><strong>{remaining.toFixed(4)}</strong></div>
    <div><small>UNIT PRICE</small><strong>{invoice.currency} {line.unitPrice}</strong></div>
    <div><small>SUBTOTAL CREDIT</small><strong>{invoice.currency} {subtotal}</strong></div>
    <div><small>TAX CREDIT</small><strong>{invoice.currency} {tax}</strong></div>
    <div><small>TOTAL CREDIT</small><strong>{invoice.currency} {total}</strong></div>
   </div>}
   <div className="credit-form-footer"><span className="muted">Creating a draft does not alter invoice reconciliation. Posting rechecks remaining quantities and is irreversible.</span><button className="button button-primary" disabled={!canWrite||saving||!line||remaining.lte(0)}>{saving?"Creating…":"Create credit note draft"}</button></div>
  </form>}

  {selected&&<div className="data-panel credit-detail">
   <div className="panel-head"><div><div className="eyebrow">CREDIT NOTE · {selected.credit_number}</div><h2>{selected.invoice_number}</h2><p className="muted">{selected.credit_date} · {selected.reason}</p></div><span className={"status-chip "+(selected.status==="posted"?"active":"neutral")}>{selected.status}</span></div>
   <div className="table-wrap"><table><thead><tr><th>DESCRIPTION</th><th>INVOICE LINE</th><th>QUANTITY</th><th>UNIT PRICE</th><th>TAX</th><th>AMOUNT</th></tr></thead><tbody>{(selected.lines||[]).map(line=><tr key={line.id}><td>{line.description}</td><td><small>{line.invoice_line_id}</small></td><td>{line.quantity}</td><td>{selected.currency} {line.unit_price}</td><td>{selected.currency} {line.tax_amount}</td><td>{selected.currency} {money(new Decimal(line.quantity).times(line.unit_price).plus(line.tax_amount))}</td></tr>)}</tbody></table></div>
   <div className="credit-detail-footer"><div><small>SUBTOTAL</small><strong>{selected.currency} {selected.subtotal}</strong><small>TAX</small><strong>{selected.currency} {selected.tax_total}</strong><small>TOTAL CREDIT</small><strong>{selected.currency} {selected.total_amount}</strong></div>
    {canWrite&&selected.status==="draft"&&<div><button className="button button-secondary" disabled={posting} onClick={voidDraft}>Void draft</button><button className="button button-primary" disabled={posting} onClick={post}>{posting?"Posting…":"Post credit note"}</button></div>}
   </div>
  </div>}

  <div className="data-panel credit-history">
   <div className="panel-head"><div><div className="eyebrow">CREDIT NOTE LEDGER</div><h2>Recent credit notes</h2></div><span className="status-chip neutral">AUDITABLE</span></div>
   <div className="table-wrap"><table><thead><tr><th>CREATED</th><th>CREDIT NOTE</th><th>INVOICE</th><th>DATE</th><th>AMOUNT</th><th>STATUS</th><th></th></tr></thead><tbody>
    {credits.items.map(item=><tr key={item.id}><td>{dateTime(item.created_at)}</td><td><strong>{item.credit_number}</strong></td><td>{item.invoice_number}</td><td>{item.credit_date}</td><td>{item.currency} {item.total_amount}</td><td><span className="status-chip neutral">{item.status}</span></td><td><button className="table-action" onClick={()=>open(item.id)}>View</button></td></tr>)}
   </tbody></table>{!credits.items.length&&!loading&&<div className="table-state">No credit notes have been created.</div>}{loading&&<div className="table-state">Loading credit note ledger…</div>}</div>
   <div className="panel-foot"><span>Draft credits do not change reconciliation · Posted credits are immutable</span><span>{credits.total} record(s)</span></div>
  </div>
  <div className="notice"><span className="notice-mark">i</span><div><strong>Posting boundary</strong><p>Only posted credit notes reduce previously billed quantities in future reconciliation. Drafts reserve quantity for review, can be voided, and have no financial effect. Posted credits cannot be edited or deleted. Credit note posting records the actor and time in the audit log.</p></div></div>
 </section>;
}
