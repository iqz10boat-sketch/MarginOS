import { useEffect, useMemo, useState } from "react";
import { api } from "../api.js";
import { useAuth } from "../auth.jsx";

const empty = { items: [], total: 0 };
const datasets = [
  { value: "cost.activities", label: "Cost activities", description: "Completed, failed, cancelled or in-progress operating activity records.", headers: "sourceSystem,sourceRecordId,activityType,status,activityTimestamp,completedAt,city,warehouse,productCategory,vendorId" },
  { value: "cost.records", label: "Cost records", description: "Direct or shared cost ledger records. Direct rows require an activityId.", headers: "sourceSystem,sourceRecordId,occurredOn,category,description,amount,currency,costScope,activityType,activityId,allocationBasis,city,warehouse,vendorId" },
  { value: "growth.spend", label: "Growth campaign spend", description: "Campaign spend records linked to a campaign UUID from GrowthPayback.", headers: "campaignId,sourceSystem,sourceRecordId,occurredOn,amount,currency,city" },
  { value: "ops.events", label: "Operational events", description: "Normalized event rows for OpsRadar. attributes is a JSON object.", headers: "entityType,entityId,eventType,eventTimestamp,sourceSystem,sourceEventId,sourceRecordId,correlationId,schemaVersion,attributes" }
];
const dateTime = value => value ? new Date(value).toLocaleString() : "—";
const batchValue = (batch, camel, snake) => batch?.[camel] ?? batch?.[snake] ?? 0;

export default function DataImports() {
  const { session } = useAuth();
  const canWrite = ["tenant_owner", "platform_admin", "finance_admin", "operations_manager"].includes(session?.tenant?.role);
  const canRead = ["tenant_owner", "platform_admin", "finance_admin", "finance_reviewer", "operations_manager", "analyst", "auditor", "viewer"].includes(session?.tenant?.role);
  const [batches, setBatches] = useState(empty);
  const [dataset, setDataset] = useState("cost.activities");
  const [file, setFile] = useState(null);
  const [csv, setCsv] = useState("");
  const [active, setActive] = useState(null);
  const [loading, setLoading] = useState(true);
  const [staging, setStaging] = useState(false);
  const [committing, setCommitting] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const selectedDataset = useMemo(() => datasets.find(item => item.value === dataset), [dataset]);
  async function load() {
    if (!canRead) { setLoading(false); return; }
    setLoading(true); setError("");
    try { setBatches(await api("/imports/batches?page=1&limit=50")); }
    catch (err) { setError(err.message); }
    finally { setLoading(false); }
  }
  useEffect(() => { load(); }, []);

  async function chooseFile(event) {
    const selected = event.target.files?.[0] || null;
    setFile(selected); setCsv(""); setError(""); setNotice(""); setActive(null);
    if (!selected) return;
    if (!selected.name.toLowerCase().endsWith(".csv")) { setError("Choose a .csv file."); setFile(null); return; }
    if (selected.size > 1_000_000) { setError("CSV exceeds the 1 MB limit."); setFile(null); return; }
    try { setCsv(await selected.text()); }
    catch { setError("The selected file could not be read."); setFile(null); }
  }
  async function stage(event) {
    event.preventDefault();
    if (!file || !csv) return;
    setStaging(true); setError(""); setNotice("");
    try {
      const result = await api("/imports/batches", { method: "POST", body: JSON.stringify({ dataset, fileName: file.name, csv }) });
      setActive(result);
      setNotice(result.status === "validated"
        ? "All rows passed schema validation. Review the preview before committing."
        : "The batch contains invalid rows. Correct the source file and upload it again; no records were imported.");
      setFile(null); setCsv(""); await load();
    } catch (err) { setError(err.message); }
    finally { setStaging(false); }
  }
  async function openBatch(id) {
    setError("");
    try { setActive(await api("/imports/batches/" + id)); }
    catch (err) { setError(err.message); }
  }
  async function commit() {
    if (!active || active.status !== "validated") return;
    setCommitting(true); setError(""); setNotice("");
    try {
      const result = await api("/imports/batches/" + active.id + "/commit", { method: "POST" });
      setActive(await api("/imports/batches/" + active.id));
      setNotice("Import committed atomically: " + result.importedRowCount + " new records, " + result.duplicateRowCount + " idempotent duplicates.");
      await load();
    } catch (err) { setError(err.message); }
    finally { setCommitting(false); }
  }
  const rows = active?.rows || [];
  const rowNumber = row => row.rowNumber ?? row.row_number;
  const rowRaw = row => row.rawRow ?? row.raw_row;
  const rowErrors = row => row.validationErrors ?? row.validation_errors ?? [];

  return <section className="page-section">
    <div className="page-heading">
      <div><div className="eyebrow">CONTROLLED DATA INGESTION</div><h1>Data Imports</h1><p className="muted">Stage CSV files, inspect validation results and commit complete batches into existing product workflows.</p></div>
      <button className="button button-secondary" onClick={load}>↻ Refresh batches</button>
    </div>
    {!canRead && <div className="notice"><span className="notice-mark">i</span><div><strong>Import access required</strong><p>Your workspace role does not have permission to inspect data import batches.</p></div></div>}
    {canRead && <>
      <div className="module-summary">
        <div><span className="summary-label">STAGED BATCHES</span><strong>{loading ? "—" : batches.total}</strong><small>Tenant-scoped import history</small></div>
        <div><span className="summary-label">ACTIVE PREVIEW</span><strong>{active ? active.status.toUpperCase() : "NONE"}</strong><small>Selected batch status</small></div>
        <div><span className="summary-label">COMMIT MODEL</span><strong>ATOMIC</strong><small>One failure rolls back the batch</small></div>
      </div>
      {error && <div className="form-error page-alert" role="alert">{error}</div>}
      {notice && <div className="success-message page-alert" role="status">{notice}</div>}
      {canWrite && <form className="data-panel import-uploader" onSubmit={stage}>
        <div className="panel-head"><div><div className="eyebrow">NEW IMPORT BATCH</div><h2>Upload a CSV file</h2><p className="muted">Select a supported dataset. Exact header names are required.</p></div><span className="status-chip neutral">MAX 1 MB · 5,000 ROWS</span></div>
        <div className="import-form-body">
          <label>Dataset<select value={dataset} onChange={event => { setDataset(event.target.value); setActive(null); }}>{datasets.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}</select></label>
          <div className="import-dataset-description"><strong>{selectedDataset.label}</strong><p>{selectedDataset.description}</p><small>Supported CSV columns</small><code>{selectedDataset.headers}</code></div>
          <label className="import-file-picker">CSV file<input type="file" accept=".csv,text/csv" onChange={chooseFile}/><small>{file ? file.name + " · " + Math.ceil(file.size / 1024) + " KB" : "Select a CSV file from your computer."}</small></label>
          <div className="import-form-actions"><span className="muted">The original file is not stored as a blob; staged row values are retained for preview and audit.</span><button className="button button-primary" disabled={!canWrite || !file || !csv || staging}>{staging ? "Staging…" : "Stage and validate"}</button></div>
        </div>
      </form>}
      {active && <div className="data-panel import-preview">
        <div className="panel-head"><div><div className="eyebrow">IMPORT PREVIEW</div><h2>{active.file_name || active.fileName}</h2><p className="muted">{active.dataset} · {active.content_sha256 || "Checksum generated"}</p></div><span className={"status-chip " + (active.status === "validated" ? "active" : active.status === "committed" ? "neutral" : "warning")}>{active.status}</span></div>
        <div className="import-summary-grid">
          <div><small>ROWS</small><strong>{batchValue(active,"rowCount","row_count")}</strong></div>
          <div><small>VALID</small><strong>{batchValue(active,"validRowCount","valid_row_count")}</strong></div>
          <div><small>INVALID</small><strong>{batchValue(active,"invalidRowCount","invalid_row_count")}</strong></div>
          <div><small>IMPORTED</small><strong>{batchValue(active,"importedRowCount","imported_row_count")}</strong></div>
          <div><small>DUPLICATES</small><strong>{batchValue(active,"duplicateRowCount","duplicate_row_count")}</strong></div>
        </div>
        <div className="table-wrap"><table><thead><tr><th>ROW</th><th>STATUS</th><th>INPUT DATA</th><th>VALIDATION</th></tr></thead><tbody>
          {rows.map(row => <tr key={row.id || rowNumber(row)}>
            <td>{rowNumber(row)}</td>
            <td><span className={"status-chip " + (row.status === "valid" || row.status === "committed" ? "active" : row.status === "duplicate" ? "neutral" : "warning")}>{row.status}</span></td>
            <td><details className="import-row-details"><summary>Inspect row</summary><pre>{JSON.stringify(row.normalized_row || row.normalizedRow || rowRaw(row), null, 2)}</pre></details></td>
            <td>{rowErrors(row).length ? <ul className="import-errors">{rowErrors(row).map((item,index) => <li key={index}>{item.field ? item.field + ": " : ""}{item.message}</li>)}</ul> : "—"}</td>
          </tr>)}
        </tbody></table>{!rows.length && <div className="table-state">Open a batch to inspect its rows.</div>}</div>
        <div className="panel-foot"><span>Atomic commit · Source idempotency · Audit event created</span>{canWrite && <button className="button button-primary button-small" disabled={active.status !== "validated" || committing} onClick={commit}>{committing ? "Committing…" : "Commit validated batch"}</button>}</div>
      </div>}
      <div className="data-panel import-history">
        <div className="panel-head"><div><div className="eyebrow">IMPORT HISTORY</div><h2>Recent batches</h2></div><span className="status-chip neutral">TENANT SCOPED</span></div>
        <div className="table-wrap"><table><thead><tr><th>CREATED</th><th>DATASET</th><th>FILE</th><th>STATUS</th><th>ROWS</th><th>IMPORTED</th><th></th></tr></thead><tbody>
          {batches.items.map(item => <tr key={item.id}><td>{dateTime(item.created_at)}</td><td>{item.dataset}</td><td><strong>{item.file_name}</strong></td><td><span className={"status-chip " + (item.status === "validated" ? "active" : item.status === "committed" ? "neutral" : "warning")}>{item.status}</span></td><td>{item.row_count}<small className="cell-sub">{item.valid_row_count} valid · {item.invalid_row_count} invalid</small></td><td>{item.imported_row_count}<small className="cell-sub">{item.duplicate_row_count} duplicates</small></td><td><button className="table-action" onClick={() => openBatch(item.id)}>View</button></td></tr>)}
        </tbody></table>{!batches.items.length && !loading && <div className="table-state">No import batches have been staged.</div>}{loading && <div className="table-state">Loading import history…</div>}</div>
        <div className="panel-foot"><span>No external provider connector configured · CSV only</span><span>{batches.total} batch(es)</span></div>
      </div>
      <div className="notice"><span className="notice-mark">i</span><div><strong>Import safety boundary</strong><p>Validation happens before commit. A rejected batch cannot be committed. Commit uses a single tenant transaction; if any row fails, all changes roll back. Re-imported source IDs follow each module’s idempotency rules. Staged row values remain in the database after upload. Do not include direct customer identifiers, credentials or secrets in CSV files.</p></div></div>
    </>}
  </section>;
}
