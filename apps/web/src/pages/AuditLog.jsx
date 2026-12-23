import { useEffect, useState } from "react";
import { api } from "../api.js";
import { useAuth } from "../auth.jsx";

const blank = { items: [], total: 0, page: 1, pages: 0 };
const dateTime = value => value ? new Date(value).toLocaleString() : "—";

export default function AuditLog() {
  const { session } = useAuth();
  const canRead = ["tenant_owner", "platform_admin", "finance_admin", "auditor"].includes(session?.tenant?.role);
  const [events, setEvents] = useState(blank);
  const [filters, setFilters] = useState({ action: "", resourceType: "", outcome: "", from: "", to: "" });
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  async function load(nextPage = page, applied = filters) {
    setLoading(true);
    setError("");
    try {
      const query = new URLSearchParams({ page: String(nextPage), limit: "25" });
      if (applied.action.trim()) query.set("action", applied.action.trim());
      if (applied.resourceType.trim()) query.set("resourceType", applied.resourceType.trim());
      if (applied.outcome) query.set("outcome", applied.outcome);
      if (applied.from) query.set("from", new Date(applied.from + "T00:00:00").toISOString());
      if (applied.to) query.set("to", new Date(applied.to + "T23:59:59.999").toISOString());
      const result = await api("/audit/events?" + query.toString());
      setEvents(result);
      setPage(nextPage);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { if (canRead) load(1); else setLoading(false); }, []);

  function apply(event) {
    event.preventDefault();
    load(1, filters);
  }

  return <section className="page-section">
    <div className="page-heading">
      <div><div className="eyebrow">WORKSPACE GOVERNANCE</div><h1>Audit Log</h1><p className="muted">Read-only record of security-relevant changes and business actions.</p></div>
      <button className="button button-secondary" onClick={() => load(page)}>↻ Refresh</button>
    </div>
    {!canRead && <div className="notice"><span className="notice-mark">i</span><div><strong>Read permission required</strong><p>Your workspace role does not have permission to inspect audit events.</p></div></div>}
    {canRead && <>
      <div className="module-summary">
        <div><span className="summary-label">MATCHING EVENTS</span><strong>{loading ? "—" : events.total}</strong><small>Tenant-scoped audit records</small></div>
        <div><span className="summary-label">PAGE</span><strong>{loading ? "—" : events.page + " / " + Math.max(events.pages, 1)}</strong><small>25 events per page</small></div>
        <div><span className="summary-label">ACCESS MODE</span><strong>READ ONLY</strong><small>Audit rows cannot be edited here</small></div>
      </div>
      {error && <div className="form-error page-alert" role="alert">{error}</div>}
      <form className="data-panel audit-filter-panel" onSubmit={apply}>
        <div className="audit-filter-grid">
          <label>Action<input maxLength={120} value={filters.action} onChange={event => setFilters({ ...filters, action: event.target.value })} placeholder="e.g. scenario.calculated"/></label>
          <label>Resource type<input maxLength={80} value={filters.resourceType} onChange={event => setFilters({ ...filters, resourceType: event.target.value })} placeholder="e.g. invoice"/></label>
          <label>Outcome<select value={filters.outcome} onChange={event => setFilters({ ...filters, outcome: event.target.value })}><option value="">All outcomes</option><option value="success">Success</option><option value="failure">Failure</option></select></label>
          <label>From<input type="date" value={filters.from} onChange={event => setFilters({ ...filters, from: event.target.value })}/></label>
          <label>To<input type="date" value={filters.to} onChange={event => setFilters({ ...filters, to: event.target.value })}/></label>
          <div className="audit-filter-actions"><button className="button button-primary">Apply filters</button><button type="button" className="button button-secondary" onClick={() => { const cleared = { action: "", resourceType: "", outcome: "", from: "", to: "" }; setFilters(cleared); load(1, cleared); }}>Clear</button></div>
        </div>
      </form>
      <div className="data-panel audit-table-panel">
        <div className="panel-head"><div><div className="eyebrow">IMMUTABLE EVENT HISTORY</div><h2>Audit events</h2></div><span className="status-chip neutral">APPEND ONLY</span></div>
        <div className="table-wrap"><table><thead><tr><th>TIME</th><th>ACTOR</th><th>ACTION</th><th>RESOURCE</th><th>REQUEST ID</th><th>OUTCOME</th><th></th></tr></thead><tbody>
          {events.items.map(item => <tr key={item.id}>
            <td>{dateTime(item.created_at)}</td>
            <td>{item.actor_email || "System"}<small className="cell-sub">{item.actor_id || "—"}</small></td>
            <td><strong>{item.action}</strong></td>
            <td>{item.resource_type}<small className="cell-sub">{item.resource_id || "—"}</small></td>
            <td><small>{item.request_id || "—"}</small></td>
            <td><span className={"status-chip " + (item.outcome === "success" ? "active" : "warning")}>{item.outcome}</span></td>
            <td><details className="audit-meta"><summary>Evidence</summary><pre>{JSON.stringify(item.metadata || {}, null, 2)}</pre></details></td>
          </tr>)}
        </tbody></table>{!events.items.length && !loading && <div className="table-state">No audit events match these filters.</div>}{loading && <div className="table-state">Loading audit events…</div>}</div>
        <div className="panel-foot"><span>Tenant-scoped query · Actor and request correlation</span><div className="audit-pagination"><button className="button button-secondary button-small" disabled={page<=1 || loading} onClick={() => load(page-1)}>Previous</button><span>{events.page} / {Math.max(events.pages,1)}</span><button className="button button-secondary button-small" disabled={page>=events.pages || loading} onClick={() => load(page+1)}>Next</button></div></div>
      </div>
      <div className="notice"><span className="notice-mark">i</span><div><strong>Audit integrity</strong><p>Audit events are append-only at the database layer. This screen never exposes mutation actions; filters are applied inside the authenticated workspace transaction.</p></div></div>
    </>}
  </section>;
}
