import { useEffect, useState } from "react";
import { api } from "../api.js";

const tabs = ["Invoices", "Vendors", "Purchase orders", "Goods received"];
const routes = { "Invoices": "/invoices", "Vendors": "/vendors", "Purchase orders": "/purchase-orders", "Goods received": "/goods-received" };

export default function SpendGuard() {
  const [tab, setTab] = useState("Invoices");
  const [data, setData] = useState({ items: [], total: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [showVendorForm, setShowVendorForm] = useState(false);
  const [vendor, setVendor] = useState({ name: "", taxId: "", email: "", defaultCurrency: "INR" });
  const [saving, setSaving] = useState(false);
  const [actionMessage, setActionMessage] = useState("");
  const [reconciliation, setReconciliation] = useState(null);

  async function load() {
    setLoading(true); setError("");
    try { setData(await api(routes[tab] + "?page=1&limit=25")); }
    catch (err) { setError(err.message); }
    finally { setLoading(false); }
  }
  useEffect(() => { load(); }, [tab]);

  async function createVendor(event) {
    event.preventDefault(); setSaving(true); setError(""); setActionMessage("");
    try {
      await api("/vendors", { method: "POST", body: JSON.stringify({ ...vendor, taxId: vendor.taxId || null, email: vendor.email || null }) });
      setVendor({ name: "", taxId: "", email: "", defaultCurrency: "INR" });
      setShowVendorForm(false); setActionMessage("Vendor record created and added to the audit history."); await load();
    } catch (err) { setError(err.message); }
    finally { setSaving(false); }
  }

  async function reconcile(invoiceId) {
    setError(""); setActionMessage(""); setReconciliation(null);
    try {
      const result = await api("/invoices/" + invoiceId + "/reconcile", {
        method: "POST", headers: { "Idempotency-Key": crypto.randomUUID() }, body: JSON.stringify({})
      });
      setReconciliation(result); setActionMessage("Reconciliation completed. The invoice has not been approved or paid.");
    } catch (err) { setError(err.message); }
  }

  return <section className="page-section">
    <div className="page-heading"><div><div className="eyebrow">FINANCIAL CONTROL</div><h1>SpendGuard</h1><p className="muted">Vendor spend assurance and evidence-based invoice reconciliation.</p></div><div className="heading-actions"><span className="status-chip active">API CONNECTED</span><button className="button button-primary" onClick={() => { setTab("Vendors"); setShowVendorForm((value) => !value); }}>+ Add vendor</button></div></div>
    <div className="module-summary"><div><span className="summary-label">RECORDS IN VIEW</span><strong>{loading ? "—" : data.total}</strong><small>{tab.toLowerCase()} in this workspace</small></div><div><span className="summary-label">RECONCILIATION</span><strong>Evidence first</strong><small>Deterministic checks · human review</small></div><div><span className="summary-label">FINANCIAL PRECISION</span><strong>Decimal-safe</strong><small>PostgreSQL NUMERIC + decimal.js</small></div></div>
    {error && <div className="form-error page-alert" role="alert">{error}</div>}
    {actionMessage && <div className="success-message page-alert" role="status">{actionMessage}</div>}
    {showVendorForm && tab === "Vendors" && <form className="inline-form" onSubmit={createVendor}><div className="inline-form-title"><div><strong>New vendor</strong><small>Creates a tenant-scoped vendor record.</small></div><button type="button" className="icon-button" onClick={() => setShowVendorForm(false)} aria-label="Close form">×</button></div><label>Vendor name<input required minLength={2} maxLength={160} value={vendor.name} onChange={(e) => setVendor({ ...vendor, name: e.target.value })} placeholder="Vendor legal name" /></label><label>Tax ID<input value={vendor.taxId} onChange={(e) => setVendor({ ...vendor, taxId: e.target.value })} placeholder="GSTIN / tax reference" /></label><label>Email<input type="email" value={vendor.email} onChange={(e) => setVendor({ ...vendor, email: e.target.value })} placeholder="accounts@vendor.com" /></label><label>Currency<select value={vendor.defaultCurrency} onChange={(e) => setVendor({ ...vendor, defaultCurrency: e.target.value })}><option value="INR">INR — Indian Rupee</option><option value="USD">USD — US Dollar</option><option value="EUR">EUR — Euro</option></select></label><button className="button button-primary" disabled={saving}>{saving ? "Saving…" : "Create vendor"}</button></form>}
    <div className="data-panel"><div className="panel-head"><div className="tab-list" role="tablist" aria-label="SpendGuard records">{tabs.map((item) => <button key={item} role="tab" aria-selected={tab === item} className={"tab-button " + (tab === item ? "selected" : "")} onClick={() => { setTab(item); setShowVendorForm(false); setReconciliation(null); }}>{item}</button>)}</div><button className="button button-secondary button-small" onClick={load}>↻ Refresh</button></div>
      {loading ? <div className="table-state">Loading records…</div> : data.items.length === 0 ? <div className="empty-state"><div className="empty-icon">⌕</div><h3>No {tab.toLowerCase()} yet</h3><p>Records created through the API will appear here. Start by adding a vendor, then connect purchase orders, receipts and invoices.</p>{tab === "Vendors" && <button className="button button-primary" onClick={() => setShowVendorForm(true)}>+ Add first vendor</button>}</div> : <div className="table-wrap"><table><thead><tr>{tab === "Invoices" ? <><th>INVOICE</th><th>VENDOR</th><th>PO</th><th>DATE</th><th>AMOUNT</th><th>STATUS</th><th>EXCEPTIONS</th><th /></> : tab === "Vendors" ? <><th>VENDOR</th><th>TAX ID</th><th>CURRENCY</th><th>EMAIL</th><th>STATUS</th><th>ADDED</th></> : tab === "Purchase orders" ? <><th>PO NUMBER</th><th>VENDOR</th><th>ORDER DATE</th><th>CURRENCY</th><th>STATUS</th></> : <><th>RECEIPT</th><th>PURCHASE ORDER</th><th>RECEIVED</th><th>STATUS</th><th>CREATED</th></>}</tr></thead><tbody>{data.items.map((row) => <tr key={row.id}>{tab === "Invoices" ? <><td><strong>{row.invoice_number}</strong><small className="cell-sub">{row.id.slice(0, 8)}</small></td><td>{row.vendor_name}</td><td>{row.po_number}</td><td>{new Date(row.invoice_date).toLocaleDateString()}</td><td className="amount-cell">{row.currency} {row.total_amount}</td><td><span className="status-chip neutral">{row.status}</span></td><td>{row.exception_count}</td><td><button className="table-action" onClick={() => reconcile(row.id)}>Reconcile</button></td></> : tab === "Vendors" ? <><td><strong>{row.name}</strong></td><td>{row.tax_id || "—"}</td><td>{row.default_currency}</td><td>{row.email || "—"}</td><td><span className="status-chip neutral">{row.status}</span></td><td>{new Date(row.created_at).toLocaleDateString()}</td></> : tab === "Purchase orders" ? <><td><strong>{row.po_number}</strong></td><td>{row.vendor_name}</td><td>{new Date(row.order_date).toLocaleDateString()}</td><td>{row.currency}</td><td><span className="status-chip neutral">{row.status}</span></td></> : <><td><strong>{row.receipt_number}</strong></td><td>{row.purchase_order_id.slice(0, 8)}</td><td>{new Date(row.received_at).toLocaleString()}</td><td><span className="status-chip neutral">{row.status}</span></td><td>{new Date(row.created_at).toLocaleDateString()}</td></>}</tr>)}</tbody></table></div>}
      <div className="panel-foot"><span>Showing {data.items.length} of {data.total} records</span><span>Tenant-scoped · Access controlled</span></div>
    </div>
    {reconciliation && <div className="recon-panel"><div className="recon-head"><div><div className="eyebrow">RECONCILIATION RESULT</div><h2>{reconciliation.status === "matched" ? "No discrepancies detected" : "Review required"}</h2><p className="muted">Run {reconciliation.id}</p></div><span className={"status-chip " + (reconciliation.status === "matched" ? "active" : "warning")}>{reconciliation.status.replaceAll("_", " ")}</span></div><div className="recon-stats"><div><small>EXCEPTIONS</small><strong>{reconciliation.exceptionCount}</strong></div><div><small>DETECTED EXPOSURE</small><strong>{reconciliation.currency} {reconciliation.exposureAmount}</strong></div></div>{reconciliation.exceptions?.length > 0 && <div className="exception-list">{reconciliation.exceptions.map((item, index) => <div className="exception-row" key={index}><div><strong>{item.code.replaceAll("_", " ")}</strong><small>{item.severity} severity · evidence linked</small></div><div><small>Expected / actual</small><strong>{item.expected ?? "—"} / {item.actual ?? "—"}</strong></div><div><small>Exposure</small><strong>{item.exposure ? reconciliation.currency + " " + item.exposure : "—"}</strong></div></div>)}</div>}<p className="muted recon-note">A reconciliation result is not a fraud determination and does not approve, reject or pay the invoice. An authorised reviewer must resolve each exception.</p></div>}
  </section>;
}
