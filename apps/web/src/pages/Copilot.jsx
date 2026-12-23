import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api.js";

const columns = {
  spend_exceptions: [
    ["vendorName", "Vendor"], ["invoiceNumber", "Invoice"], ["code", "Exception"],
    ["severity", "Severity"], ["exceptionExposure", "Exposure"], ["currency", "Currency"]
  ],
  operations_exceptions: [
    ["entityType", "Entity"], ["entityId", "Entity ID"], ["code", "Finding"],
    ["severity", "Severity"], ["priorityScore", "Priority"], ["eventType", "Source event"]
  ],
  cost_metrics: [
    ["activityType", "Activity"], ["city", "City"], ["periodStart", "From"],
    ["periodEnd", "To"], ["costPerCompletedActivity", "Cost / completed"], ["currency", "Currency"], ["formulaVersion", "Formula"]
  ],
  growth_metrics: [
    ["campaignName", "Campaign"], ["currency", "Currency"], ["customerAcquisitionCost", "CAC"],
    ["cacPaybackMonths", "Payback (months)"], ["recordedRetentionRate", "Retention (%)"],
    ["economicsCoverageRate", "Coverage (%)"], ["formulaVersion", "Formula"]
  ],
  scenario_runs: [
    ["name", "Scenario"], ["growthCurrency", "Growth currency"], ["projectedCac", "Projected CAC"],
    ["projectedPaybackMonths", "Payback (months)"], ["costCurrency", "Cost currency"],
    ["projectedTotalCost", "Projected cost"], ["formulaVersion", "Formula"]
  ]
};

const dateTime = value => value ? new Date(value).toLocaleString() : "—";
const display = value => value === null || value === undefined || value === "" ? "—" : String(value);
const money = (value, currency) => value === null || value === undefined ? "—" : (currency || "") + " " + value;
const formatCell = (row, key) => {
  if (key === "exceptionExposure") return row.exceptionExposure === null ? "—" : money(row.exceptionExposure, row.currency);
  if (key === "createdAt" || key === "eventTimestamp" || key === "recordedAt") return dateTime(row[key]);
  if (key === "periodStart" || key === "periodEnd" || key === "acquisitionPeriodStart" || key === "acquisitionPeriodEnd") return display(row[key]);
  return display(row[key]);
};

function ResultsTable({ section }) {
  const fields = columns[section.id] || [];
  if (!section.items.length) {
    return <div className="copilot-empty-result">No matching records are currently stored for this workspace.</div>;
  }
  return <div className="table-wrap copilot-table-wrap">
    <table className="copilot-table">
      <thead><tr>{fields.map(([key, label]) => <th key={key}>{label}</th>)}</tr></thead>
      <tbody>{section.items.map(row => <tr key={row.id}>{fields.map(([key]) => <td key={key}>{formatCell(row, key)}</td>)}</tr>)}</tbody>
    </table>
  </div>;
}

function SectionResult({ section }) {
  return <section className="data-panel copilot-result-section">
    <div className="panel-head">
      <div><strong>{section.title}</strong><small>{section.label} · showing {section.shown} of {section.total}</small></div>
      <Link className="copilot-source-link" to={section.href}>Open source module ↗</Link>
    </div>
    <ResultsTable section={section} />
  </section>;
}

export default function Copilot() {
  const [capabilities, setCapabilities] = useState([]);
  const [question, setQuestion] = useState("");
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(false);
  const [loadingCapabilities, setLoadingCapabilities] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    api("/copilot/capabilities")
      .then(data => { if (active) setCapabilities(data.capabilities || []); })
      .catch(err => { if (active) setError(err.message); })
      .finally(() => { if (active) setLoadingCapabilities(false); });
    return () => { active = false; };
  }, []);

  async function ask(value = question) {
    const submitted = value.trim();
    if (submitted.length < 4 || loading) return;
    setQuestion(submitted);
    setLoading(true);
    setError("");
    setResult(null);
    try {
      const data = await api("/copilot/ask", {
        method: "POST",
        body: JSON.stringify({ question: submitted })
      });
      setResult(data);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  return <section className="page-section">
    <div className="page-heading copilot-heading">
      <div>
        <div className="eyebrow">GOVERNED BUSINESS EVIDENCE</div>
        <h1>Evidence Copilot</h1>
        <p className="muted">Ask about records already held in MarginOS. Answers are grounded in registered, tenant-scoped queries and link back to source modules.</p>
      </div>
      <div className="copilot-status"><span className="status-chip active">READ-ONLY BETA</span><span className="status-chip neutral">NO MODEL CONNECTED</span></div>
    </div>

    <div className="copilot-intro">
      <div className="copilot-intro-mark">✳</div>
      <div><strong>Evidence first. No invented numbers.</strong><p>This first release routes your question to a fixed query over records your role is allowed to read. It does not execute arbitrary SQL, make financial decisions or generate forecasts.</p></div>
    </div>

    <section className="copilot-ask-panel">
      <div className="eyebrow">ASK YOUR WORKSPACE</div>
      <form className="copilot-form" onSubmit={event => { event.preventDefault(); ask(); }}>
        <label className="sr-only" htmlFor="copilot-question">Ask a question about your workspace</label>
        <textarea id="copilot-question" rows="3" maxLength="500" value={question} onChange={event => setQuestion(event.target.value)} placeholder="For example: Show open invoice reconciliation exceptions…" />
        <div className="copilot-form-foot"><span>{question.length}/500 characters · Questions are not stored in the audit log</span><button className="button button-primary" type="submit" disabled={loading || question.trim().length < 4}>{loading ? "Checking evidence…" : "Ask Evidence Copilot →"}</button></div>
      </form>
      <div className="copilot-suggestions">
        <span className="eyebrow">SUPPORTED QUESTIONS</span>
        {loadingCapabilities ? <span className="muted">Loading available query tools…</span> : capabilities.map(item =>
          <button key={item.id} type="button" onClick={() => { setQuestion(item.example); ask(item.example); }} disabled={loading}>{item.example}</button>
        )}
        {!loadingCapabilities && capabilities.length === 0 && <span className="muted">No evidence query tools are available for this account role.</span>}
      </div>
    </section>

    {error && <div className="form-error page-alert" role="alert">{error}</div>}

    {loading && <div className="copilot-loading"><span className="copilot-spinner" /> Running a registered read-only query against your workspace…</div>}

    {result && <div className="copilot-response">
      <div className="copilot-answer">
        <div className="copilot-answer-top"><div><div className="eyebrow">EVIDENCE RESPONSE</div><h2>{result.title}</h2></div><span className="status-chip active">VERIFIED QUERY</span></div>
        <p>{result.answer}</p>
        <div className="copilot-answer-meta"><span>Generated {dateTime(result.generatedAt)}</span><span>Method: {result.method}</span><span>Model connected: No</span></div>
      </div>

      <div className="copilot-results-heading"><div><div className="eyebrow">SOURCE RECORDS</div><h2>What the answer is based on</h2></div><span className="source-note"><i /> {result.evidence.length} evidence reference(s)</span></div>
      {result.sections.map(section => <SectionResult key={section.id} section={section} />)}

      <section className="copilot-evidence">
        <div className="eyebrow">EVIDENCE REFERENCES</div>
        {result.evidence.length ? <div className="copilot-evidence-list">{result.evidence.map(item =>
          <div key={item.sourceType + item.id} className="copilot-evidence-item">
            <span className="copilot-evidence-id">{item.id.slice(0, 8)}…</span>
            <div><strong>{item.label}</strong><small>{item.sourceType.replaceAll("_", " ")} · {dateTime(item.recordedAt)}</small></div>
            <Link to={item.href}>View ↗</Link>
          </div>
        )}</div> : <p className="muted">No source records matched this query. The zero-result response is not evidence that no issue exists outside data currently loaded into MarginOS.</p>}
      </section>

      <details className="copilot-limitations">
        <summary>How this answer was produced and its limits</summary>
        <ul>{result.limitations.map(item => <li key={item}>{item}</li>)}</ul>
      </details>
    </div>}

    {!result && !loading && <div className="copilot-empty-state">
      <div className="copilot-empty-icon">⌕</div><h2>Your records, with a clear trail.</h2>
      <p>Start with an invoice exception, an operational finding, a saved unit-cost metric, campaign payback or a scenario run. Each answer includes source references you can open and verify.</p>
    </div>}
  </section>;
}
