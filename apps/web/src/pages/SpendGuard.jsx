import { useEffect, useMemo, useState } from "react";
import Decimal from "decimal.js";
import { api } from "../api.js";

const tabs = ["Invoices", "Vendors", "Contracts", "Purchase orders", "Goods received"];
const routes = { "Invoices": "/invoices", "Vendors": "/vendors", "Contracts": "/contracts", "Purchase orders": "/purchase-orders", "Goods received": "/goods-received" };
const today = new Date().toISOString().slice(0, 10);

const blankDraft = {
  name: "", taxId: "", email: "", defaultCurrency: "INR",
  vendorId: "", poNumber: "", orderDate: today, currency: "INR", contractId: "", contractRateId: "",
  contractNumber: "", contractValidFrom: today, contractValidTo: "",
  rateCode: "", rateDescription: "", rateUnit: "delivery", rateUnitPrice: "0.0000", rateEffectiveFrom: today, rateEffectiveTo: "",
  description: "", orderedQuantity: "1", unitPrice: "0.00",
  purchaseOrderId: "", purchaseOrderLineId: "", receiptNumber: "",
  acceptedQuantity: "0", rejectedQuantity: "0",
  invoiceNumber: "", invoiceDate: today, invoiceQuantity: "1",
  invoiceUnitPrice: "0.00", taxAmount: "0.00", additionalCharges: "0.00"
};

function toMoney(value) {
  return new Decimal(value || "0").toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2);
}

export default function SpendGuard() {
  const [tab, setTab] = useState("Invoices");
  const [data, setData] = useState({ items: [], total: 0 });
  const [references, setReferences] = useState({ vendors: [], purchaseOrders: [], contracts: [] });
  const [contractRates, setContractRates] = useState([]);
  const [selectedContract, setSelectedContract] = useState(null);
  const [rateFormOpen, setRateFormOpen] = useState(false);
  const [savingRate, setSavingRate] = useState(false);
  const [rateDraft, setRateDraft] = useState({ rateCode: "", description: "", unit: "delivery", unitRate: "0.0000", effectiveFrom: today, effectiveTo: "" });
  const [loading, setLoading] = useState(true);
  const [referencesLoading, setReferencesLoading] = useState(false);
  const [error, setError] = useState("");
  const [formOpen, setFormOpen] = useState(false);
  const [draft, setDraft] = useState(blankDraft);
  const [saving, setSaving] = useState(false);
  const [reconcilingId, setReconcilingId] = useState(null);
  const [actionMessage, setActionMessage] = useState("");
  const [reconciliation, setReconciliation] = useState(null);
  const [resolutionDrafts, setResolutionDrafts] = useState({});
  const [resolvingId, setResolvingId] = useState(null);

  async function load() {
    setLoading(true);
    setError("");
    try { setData(await api(routes[tab] + "?page=1&limit=100")); }
    catch (err) { setError(err.message); }
    finally { setLoading(false); }
  }

  async function loadReferences() {
    setReferencesLoading(true);
    try {
      const [vendors, purchaseOrders, contracts] = await Promise.all([
        api("/vendors?page=1&limit=100"),
        api("/purchase-orders?page=1&limit=100"),
        api("/contracts?page=1&limit=100")
      ]);
      setReferences({ vendors: vendors.items, purchaseOrders: purchaseOrders.items, contracts: contracts.items });
    } catch (err) {
      setError((current) => current || err.message);
    } finally { setReferencesLoading(false); }
  }

  useEffect(() => { load(); }, [tab]);
  useEffect(() => { loadReferences(); }, []);

  const selectedPO = useMemo(
    () => references.purchaseOrders.find((item) => item.id === draft.purchaseOrderId) ?? null,
    [references.purchaseOrders, draft.purchaseOrderId]
  );
  const selectedPOLine = useMemo(
    () => selectedPO?.lines?.find((line) => line.id === draft.purchaseOrderLineId) ?? null,
    [selectedPO, draft.purchaseOrderLineId]
  );

  function changeDraft(event) {
    const { name, value } = event.target;
    setDraft((current) => {
      const next = { ...current, [name]: value };
      if (name === "purchaseOrderId") {
        const po = references.purchaseOrders.find((item) => item.id === value);
        next.purchaseOrderLineId = po?.lines?.[0]?.id ?? "";
      }
      if (name === "vendorId") {
        const vendor = references.vendors.find((item) => item.id === value);
        next.currency = vendor?.default_currency ?? "INR";
        next.contractId = "";
        next.contractRateId = "";
      }
      if (name === "contractRateId") {
        const rate = contractRates.find((item) => item.id === value);
        if (rate) {
          next.description = rate.description;
          next.unitPrice = rate.unit_rate;
        }
      }
      return next;
    });
    if (name === "contractId") {
      if (!value) {
        setContractRates([]);
        setDraft(current => ({ ...current, contractRateId: "" }));
      } else {
        api("/contracts/" + value + "/rates").then(result => {
          const items = result.items || [];
          setContractRates(items);
          setDraft(current => {
            const rate = items[0];
            return { ...current, contractRateId: rate?.id || "", description: rate?.description || current.description, unitPrice: rate?.unit_rate || current.unitPrice };
          });
        }).catch(err => setError(err.message));
      }
    }
  }

  function openCreateForm() {
    setError("");
    setActionMessage("");
    setSelectedContract(null);
    setContractRates([]);
    setRateFormOpen(false);
    setDraft((current) => ({
      ...blankDraft,
      vendorId: references.vendors[0]?.id ?? "",
      purchaseOrderId: references.purchaseOrders[0]?.id ?? "",
      purchaseOrderLineId: references.purchaseOrders[0]?.lines?.[0]?.id ?? "",
      currency: references.vendors[0]?.default_currency ?? "INR",
      contractId: ""
    }));
    setFormOpen((value) => !value);
  }

  async function createRecord(event) {
    event.preventDefault();
    setSaving(true);
    setError("");
    setActionMessage("");
    try {
      if (tab === "Contracts") {
        await api("/contracts", { method: "POST", body: JSON.stringify({
          vendorId: draft.vendorId, contractNumber: draft.contractNumber,
          validFrom: draft.contractValidFrom, validTo: draft.contractValidTo || null,
          currency: draft.currency
        }) });
        setActionMessage("Contract draft created. Add effective-dated rates, then activate it before creating a linked PO.");
      } else if (tab === "Vendors") {
        await api("/vendors", {
          method: "POST",
          body: JSON.stringify({
            name: draft.name,
            taxId: draft.taxId || null,
            email: draft.email || null,
            defaultCurrency: draft.defaultCurrency
          })
        });
        setActionMessage("Vendor created and recorded in the audit history.");
      } else if (tab === "Purchase orders") {
        await api("/purchase-orders", {
          method: "POST",
          body: JSON.stringify({
            vendorId: draft.vendorId,
            poNumber: draft.poNumber,
            orderDate: draft.orderDate,
            currency: draft.currency,
            contractId: draft.contractId || null,
            lines: [{ description: draft.description, quantity: draft.orderedQuantity, unitPrice: draft.unitPrice, contractRateId: draft.contractId ? draft.contractRateId : null }]
          })
        });
        setActionMessage("Purchase order created with its line record.");
      } else if (tab === "Goods received") {
        await api("/goods-received", {
          method: "POST",
          body: JSON.stringify({
            purchaseOrderId: draft.purchaseOrderId,
            receiptNumber: draft.receiptNumber,
            lines: [{
              purchaseOrderLineId: draft.purchaseOrderLineId,
              acceptedQuantity: draft.acceptedQuantity,
              rejectedQuantity: draft.rejectedQuantity
            }]
          })
        });
        setActionMessage("Goods receipt recorded. Accepted and rejected quantities are preserved separately.");
      } else if (tab === "Invoices") {
        if (!selectedPO || !selectedPOLine) throw new Error("Choose a purchase order line before creating an invoice.");
        const subtotal = toMoney(new Decimal(draft.invoiceQuantity).times(draft.invoiceUnitPrice).toString());
        const taxTotal = toMoney(draft.taxAmount);
        const additionalCharges = toMoney(draft.additionalCharges);
        const totalAmount = toMoney(new Decimal(subtotal).plus(taxTotal).plus(additionalCharges).toString());
        await api("/invoices", {
          method: "POST",
          body: JSON.stringify({
            vendorId: selectedPO.vendor_id,
            purchaseOrderId: selectedPO.id,
            invoiceNumber: draft.invoiceNumber,
            invoiceDate: draft.invoiceDate,
            currency: selectedPO.currency,
            subtotal,
            taxTotal,
            additionalCharges,
            totalAmount,
            lines: [{
              purchaseOrderLineId: selectedPOLine.id,
              description: draft.description || selectedPOLine.description,
              quantity: draft.invoiceQuantity,
              unitPrice: draft.invoiceUnitPrice,
              taxAmount
            }]
          })
        });
        setActionMessage("Invoice submitted for reconciliation. No approval or payment action has been taken.");
      }
      setFormOpen(false);
      setDraft(blankDraft);
      setContractRates([]);
      await Promise.all([load(), loadReferences()]);
    } catch (err) { setError(err.message); }
    finally { setSaving(false); }
  }

  async function reconcile(invoiceId) {
    setError("");
    setActionMessage("");
    setReconciliation(null);
    setReconcilingId(invoiceId);
    try {
      const result = await api("/invoices/" + invoiceId + "/reconcile", {
        method: "POST",
        headers: { "Idempotency-Key": crypto.randomUUID() },
        body: JSON.stringify({})
      });
      const detail = await api("/reconciliations/" + result.id);
      setReconciliation(detail);
      setActionMessage("Reconciliation completed. The invoice has not been approved or paid.");
    } catch (err) { setError(err.message); }
    finally { setReconcilingId(null); }
  }

  async function resolveException(exceptionId, resolution) {
    const draftValue = resolutionDrafts[exceptionId] ?? {};
    setError("");
    setResolvingId(exceptionId);
    try {
      await api("/reconciliation-exceptions/" + exceptionId + "/resolve", {
        method: "POST",
        body: JSON.stringify({
          resolution,
          resolutionNote: draftValue.note || ""
        })
      });
      const detail = await api("/reconciliations/" + reconciliation.id);
      setReconciliation(detail);
      setActionMessage("Reviewer decision saved to the audit history.");
    } catch (err) { setError(err.message); }
    finally { setResolvingId(null); }
  }

  const actionLabel = {
    "Invoices": "Create invoice",
    "Vendors": "Add vendor",
    "Purchase orders": "Create PO",
    "Goods received": "Record receipt",
    "Contracts": "Create contract"
  }[tab];

  return <section className="page-section">
    <div className="page-heading">
      <div>
        <div className="eyebrow">FINANCIAL CONTROL</div>
        <h1>SpendGuard</h1>
        <p className="muted">Vendor spend assurance and evidence-based invoice reconciliation.</p>
      </div>
      <div className="heading-actions">
        <span className="status-chip active">API CONNECTED</span>
        <button className="button button-primary" onClick={openCreateForm}>+ {actionLabel}</button>
      </div>
    </div>

    <div className="module-summary">
      <div><span className="summary-label">RECORDS IN VIEW</span><strong>{loading ? "—" : data.total}</strong><small>{tab.toLowerCase()} in this workspace</small></div>
      <div><span className="summary-label">RECONCILIATION</span><strong>Evidence first</strong><small>Deterministic checks · human review</small></div>
      <div><span className="summary-label">FINANCIAL PRECISION</span><strong>Decimal-safe</strong><small>PostgreSQL NUMERIC + decimal.js</small></div>
    </div>

    {error && <div className="form-error page-alert" role="alert">{error}</div>}
    {actionMessage && <div className="success-message page-alert" role="status">{actionMessage}</div>}

    {formOpen && <form className="inline-form spend-form" onSubmit={createRecord}>
      <div className="inline-form-title">
        <div><strong>{actionLabel}</strong><small>All records are tenant-scoped and written with audit history.</small></div>
        <button type="button" className="icon-button" onClick={() => setFormOpen(false)} aria-label="Close form">×</button>
      </div>

      {tab === "Vendors" && <>
        <label>Vendor name<input name="name" required minLength={2} maxLength={160} value={draft.name} onChange={changeDraft} placeholder="Vendor legal name" /></label>
        <label>Tax ID<input name="taxId" value={draft.taxId} onChange={changeDraft} placeholder="GSTIN / tax reference" /></label>
        <label>Email<input name="email" type="email" value={draft.email} onChange={changeDraft} placeholder="accounts@vendor.com" /></label>
        <label>Currency<select name="defaultCurrency" value={draft.defaultCurrency} onChange={changeDraft}><option value="INR">INR — Indian Rupee</option><option value="USD">USD — US Dollar</option><option value="EUR">EUR — Euro</option></select></label>
      </>}

      {tab === "Purchase orders" && <>
        <label>Vendor<select name="vendorId" required value={draft.vendorId} onChange={changeDraft}><option value="">Choose vendor</option>{references.vendors.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
        <label>PO number<input name="poNumber" required maxLength={80} value={draft.poNumber} onChange={changeDraft} /></label>
        <label>Order date<input name="orderDate" type="date" required value={draft.orderDate} onChange={changeDraft} /></label>
        <label>Currency<select name="currency" value={draft.currency} onChange={changeDraft}><option value="INR">INR</option><option value="USD">USD</option><option value="EUR">EUR</option></select></label>
        <label>Line description<input name="description" required value={draft.description} onChange={changeDraft} /></label>
        <label>Ordered quantity<input name="orderedQuantity" required inputMode="decimal" pattern="\d+(\.\d{1,4})?" value={draft.orderedQuantity} onChange={changeDraft} /></label>
        <label>Agreed unit rate<input name="unitPrice" required inputMode="decimal" pattern="\d+(\.\d{1,4})?" value={draft.unitPrice} onChange={changeDraft} /></label>
      </>}

      {tab === "Goods received" && <>
        <label>Purchase order<select name="purchaseOrderId" required value={draft.purchaseOrderId} onChange={changeDraft}><option value="">Choose PO</option>{references.purchaseOrders.map((item) => <option key={item.id} value={item.id}>{item.po_number} · {item.vendor_name}</option>)}</select></label>
        <label>PO line<select name="purchaseOrderLineId" required value={draft.purchaseOrderLineId} onChange={changeDraft}><option value="">Choose line</option>{(selectedPO?.lines ?? []).map((line) => <option key={line.id} value={line.id}>{line.description} · ordered {line.orderedQuantity}</option>)}</select></label>
        <label>Receipt number<input name="receiptNumber" required maxLength={80} value={draft.receiptNumber} onChange={changeDraft} /></label>
        <label>Accepted quantity<input name="acceptedQuantity" required inputMode="decimal" pattern="\d+(\.\d{1,4})?" value={draft.acceptedQuantity} onChange={changeDraft} /></label>
        <label>Rejected quantity<input name="rejectedQuantity" required inputMode="decimal" pattern="\d+(\.\d{1,4})?" value={draft.rejectedQuantity} onChange={changeDraft} /></label>
      </>}

      {tab === "Invoices" && <>
        <label>Purchase order<select name="purchaseOrderId" required value={draft.purchaseOrderId} onChange={changeDraft}><option value="">Choose PO</option>{references.purchaseOrders.map((item) => <option key={item.id} value={item.id}>{item.po_number} · {item.vendor_name}</option>)}</select></label>
        <label>PO line<select name="purchaseOrderLineId" required value={draft.purchaseOrderLineId} onChange={changeDraft}><option value="">Choose line</option>{(selectedPO?.lines ?? []).map((line) => <option key={line.id} value={line.id}>{line.description} · rate {line.unitPrice}</option>)}</select></label>
        <label>Invoice number<input name="invoiceNumber" required maxLength={80} value={draft.invoiceNumber} onChange={changeDraft} /></label>
        <label>Invoice date<input name="invoiceDate" type="date" required value={draft.invoiceDate} onChange={changeDraft} /></label>
        <label>Invoice quantity<input name="invoiceQuantity" required inputMode="decimal" pattern="\d+(\.\d{1,4})?" value={draft.invoiceQuantity} onChange={changeDraft} /></label>
        <label>Invoice unit rate<input name="invoiceUnitPrice" required inputMode="decimal" pattern="\d+(\.\d{1,4})?" value={draft.invoiceUnitPrice} onChange={changeDraft} /></label>
        <label>Line description<input name="description" value={draft.description} onChange={changeDraft} placeholder={selectedPOLine?.description || "Description"} /></label>
        <label>Tax amount<input name="taxAmount" required inputMode="decimal" pattern="\d+(\.\d{1,2})?" value={draft.taxAmount} onChange={changeDraft} /></label>
        <label>Additional charges<input name="additionalCharges" required inputMode="decimal" pattern="\d+(\.\d{1,2})?" value={draft.additionalCharges} onChange={changeDraft} /></label>
        <div className="calculated-total"><small>CALCULATED FROM DECIMAL INPUTS</small><span>Subtotal <strong>{selectedPO?.currency ?? "INR"} {selectedPOLine ? toMoney(new Decimal(draft.invoiceQuantity || "0").times(draft.invoiceUnitPrice || "0").toString()) : "0.00"}</strong></span><span>Total <strong>{selectedPO?.currency ?? "INR"} {toMoney(new Decimal(draft.invoiceQuantity || "0").times(draft.invoiceUnitPrice || "0").plus(draft.taxAmount || "0").plus(draft.additionalCharges || "0").toString())}</strong></span></div>
      </>}

      {((tab === "Purchase orders" || tab === "Vendors") && referencesLoading) && <p className="muted form-hint">Loading reference records…</p>}
      {tab !== "Vendors" && tab !== "Purchase orders" && references.purchaseOrders.length === 0 && <p className="muted form-hint">Create a vendor and purchase order first.</p>}
      {tab === "Purchase orders" && references.vendors.length === 0 && <p className="muted form-hint">Create a vendor before creating a purchase order.</p>}
      <button className="button button-primary" disabled={saving || referencesLoading || (tab === "Purchase orders" && references.vendors.length === 0) || ((tab === "Invoices" || tab === "Goods received") && !selectedPOLine)}>{saving ? "Saving…" : actionLabel}</button>
    </form>}

    <div className="data-panel">
      <div className="panel-head">
        <div className="tab-list" role="tablist" aria-label="SpendGuard records">
          {tabs.map((item) => <button key={item} role="tab" aria-selected={tab === item} className={"tab-button " + (tab === item ? "selected" : "")} onClick={() => { setTab(item); setFormOpen(false); setReconciliation(null); }}>{item}</button>)}
        </div>
        <button className="button button-secondary button-small" onClick={load}>↻ Refresh</button>
      </div>
      {loading ? <div className="table-state">Loading records…</div> : data.items.length === 0 ? (
        <div className="empty-state">
          <div className="empty-icon">⌕</div><h3>No {tab.toLowerCase()} yet</h3>
          <p>Create records here to connect the vendor → PO → receipt → invoice workflow. Financial checks run against stored source records.</p>
          <button className="button button-primary" onClick={openCreateForm}>+ {actionLabel}</button>
        </div>
      ) : <div className="table-wrap"><table>
        <thead><tr>
          {tab === "Invoices" ? <><th>INVOICE</th><th>VENDOR</th><th>PO</th><th>DATE</th><th>AMOUNT</th><th>STATUS</th><th>EXCEPTIONS</th><th /></>
            : tab === "Vendors" ? <><th>VENDOR</th><th>TAX ID</th><th>CURRENCY</th><th>EMAIL</th><th>STATUS</th><th>ADDED</th></>
            : tab === "Purchase orders" ? <><th>PO NUMBER</th><th>VENDOR</th><th>ORDER DATE</th><th>CURRENCY</th><th>STATUS</th><th>LINES</th></>
            : <><th>RECEIPT</th><th>PURCHASE ORDER</th><th>RECEIVED</th><th>STATUS</th><th>CREATED</th></>}
        </tr></thead>
        <tbody>{data.items.map((row) => <tr key={row.id}>
          {tab === "Invoices" ? <><td><strong>{row.invoice_number}</strong><small className="cell-sub">{row.id.slice(0, 8)}</small></td><td>{row.vendor_name}</td><td>{row.po_number}</td><td>{new Date(row.invoice_date).toLocaleDateString()}</td><td className="amount-cell">{row.currency} {row.total_amount}</td><td><span className="status-chip neutral">{row.status}</span></td><td>{row.exception_count}</td><td><button className="table-action" disabled={reconcilingId === row.id} onClick={() => reconcile(row.id)}>{reconcilingId === row.id ? "Checking…" : "Reconcile"}</button></td></>
            : tab === "Vendors" ? <><td><strong>{row.name}</strong></td><td>{row.tax_id || "—"}</td><td>{row.default_currency}</td><td>{row.email || "—"}</td><td><span className="status-chip neutral">{row.status}</span></td><td>{new Date(row.created_at).toLocaleDateString()}</td></>
            : tab === "Purchase orders" ? <><td><strong>{row.po_number}</strong></td><td>{row.vendor_name}</td><td>{new Date(row.order_date).toLocaleDateString()}</td><td>{row.currency}</td><td><span className="status-chip neutral">{row.status}</span></td><td>{row.lines?.length ?? "—"}</td></>
            : <><td><strong>{row.receipt_number}</strong></td><td>{row.purchase_order_id.slice(0, 8)}</td><td>{new Date(row.received_at).toLocaleString()}</td><td><span className="status-chip neutral">{row.status}</span></td><td>{new Date(row.created_at).toLocaleDateString()}</td></>}
        </tr>)}</tbody>
      </table></div>}
      <div className="panel-foot"><span>Showing {data.items.length} of {data.total} records</span><span>Tenant-scoped · Access controlled</span></div>
    </div>

    {reconciliation && <div className="recon-panel">
      <div className="recon-head">
        <div><div className="eyebrow">RECONCILIATION RESULT</div><h2>{reconciliation.status === "matched" ? "No discrepancies detected" : "Review required"}</h2><p className="muted">Run {reconciliation.id}</p></div>
        <span className={"status-chip " + (reconciliation.status === "matched" ? "active" : "warning")}>{reconciliation.status.replaceAll("_", " ")}</span>
      </div>
      <div className="recon-stats">
        <div><small>EXCEPTIONS</small><strong>{reconciliation.exception_count}</strong></div>
        <div><small>DETECTED EXPOSURE</small><strong>{reconciliation.currency} {reconciliation.exposure_amount}</strong></div>
      </div>
      {reconciliation.exceptions?.length > 0 && <div className="exception-list">
        {reconciliation.exceptions.map((item) => <div className="exception-review" key={item.id}>
          <div className="exception-row">
            <div><strong>{item.code.replaceAll("_", " ")}</strong><small>{item.severity} severity · {item.review_status}</small></div>
            <div><small>Expected / actual</small><strong>{item.expected_value ?? "—"} / {item.actual_value ?? "—"}</strong></div>
            <div><small>Exposure</small><strong>{item.exposure_value ? reconciliation.currency + " " + item.exposure_value : "Not calculated"}</strong></div>
          </div>
          {item.review_status === "open" ? <div className="resolution-controls">
            <textarea aria-label="Reviewer resolution note" minLength={8} maxLength={2000} placeholder="Explain the evidence reviewed and the decision (at least 8 characters)." value={resolutionDrafts[item.id]?.note ?? ""} onChange={(event) => setResolutionDrafts((current) => ({ ...current, [item.id]: { ...current[item.id], note: event.target.value } }))} />
            <div className="resolution-actions">
              <button className="button button-secondary button-small" disabled={resolvingId === item.id || (resolutionDrafts[item.id]?.note ?? "").trim().length < 8} onClick={() => resolveException(item.id, "accepted_risk")}>Accept risk</button>
              <button className="button button-primary button-small" disabled={resolvingId === item.id || (resolutionDrafts[item.id]?.note ?? "").trim().length < 8} onClick={() => resolveException(item.id, "resolved")}>{resolvingId === item.id ? "Saving…" : "Mark resolved"}</button>
            </div>
          </div> : <p className="muted resolved-note">Reviewer note: {item.resolution_note || "No note recorded"}</p>}
        </div>)}
      </div>}
      <p className="muted recon-note">An exception is not a fraud determination. Detected exposure is not a confirmed loss or recovery. Reviewer decisions are recorded; reconciliation never approves, rejects or pays an invoice.</p>
    </div>}
  </section>;
}
