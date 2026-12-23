import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api.js";
import { useAuth } from "../auth.jsx";

const empty = { items: [], total: 0 };
const initialAssumptions = () => ({
  marketingSpendChangePct: 0,
  acquisitionVolumeChangePct: 0,
  contributionPerActiveChangePct: 0,
  retentionChangePp: 0,
  activityVolumeChangePct: 0,
  costPerActivityChangePct: 0
});
const fmt = value => value === null || value === undefined || value === "" ? "—" : String(value);
const money = (value, currency) => value === null || value === undefined ? "—" : currency + " " + value;
const dateTime = value => value ? new Date(value).toLocaleString() : "—";
const shortId = value => value ? value.slice(0, 8) + "…" : "Not attached";

function MetricRow({ label, baseline, projected }) {
  return <tr><td>{label}</td><td className="amount-cell">{fmt(baseline)}</td><td className="amount-cell">{fmt(projected)}</td></tr>;
}
function AssumptionCard({ label, value, suffix = "%" }) {
  const numeric = Number(value);
  return <div className="scenario-assumption"><small>{label}</small><strong>{numeric > 0 ? "+" : ""}{fmt(value)}{suffix}</strong></div>;
}

export default function ScenarioLab() {
  const { session } = useAuth();
  const role = session?.tenant?.role;
  const canRead = ["tenant_owner", "platform_admin", "finance_admin", "finance_reviewer", "operations_manager", "analyst", "auditor", "viewer"].includes(role);
  const canWrite = ["tenant_owner", "platform_admin", "finance_admin", "operations_manager"].includes(role);
  const [baselines, setBaselines] = useState({ growth: empty, cost: empty });
  const [runs, setRuns] = useState(empty);
  const [selectedRun, setSelectedRun] = useState(null);
  const [draft, setDraft] = useState({
    name: "Scenario " + new Date().toISOString().slice(0, 10),
    growthMetricRunId: "",
    costMetricRunId: "",
    ...initialAssumptions()
  });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function load(preferredRunId = null) {
    setLoading(true);
    setError("");
    try {
      const [baselineData, runData] = await Promise.all([
        api("/scenarios/baselines?page=1&limit=100"),
        api("/scenarios/runs?page=1&limit=100")
      ]);
      setBaselines(baselineData);
      setRuns(runData);
      setDraft(current => ({
        ...current,
        growthMetricRunId: current.growthMetricRunId || baselineData.growth.items[0]?.id || "",
        costMetricRunId: current.costMetricRunId
      }));
      const runId = preferredRunId || selectedRun?.id || runData.items[0]?.id || null;
      if (runId) setSelectedRun(await api("/scenarios/runs/" + runId));
      else setSelectedRun(null);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { load(); }, []);

  async function selectRun(runId) {
    setError("");
    try {
      setSelectedRun(await api("/scenarios/runs/" + runId));
    } catch (err) {
      setError(err.message);
    }
  }

  async function submit(event) {
    event.preventDefault();
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const payload = {
        name: draft.name,
        growthMetricRunId: draft.growthMetricRunId,
        costMetricRunId: draft.costMetricRunId || null,
        marketingSpendChangePct: Number(draft.marketingSpendChangePct),
        acquisitionVolumeChangePct: Number(draft.acquisitionVolumeChangePct),
        contributionPerActiveChangePct: Number(draft.contributionPerActiveChangePct),
        retentionChangePp: Number(draft.retentionChangePp),
        activityVolumeChangePct: Number(draft.activityVolumeChangePct),
        costPerActivityChangePct: Number(draft.costPerActivityChangePct)
      };
      const created = await api("/scenarios/runs", { method: "POST", body: JSON.stringify(payload) });
      setNotice("Scenario saved as an immutable simulation snapshot.");
      setSelectedRun(created);
      await load(created.id);
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  const selectedGrowth = baselines.growth.items.find(item => item.id === draft.growthMetricRunId);
  const selectedCost = baselines.cost.items.find(item => item.id === draft.costMetricRunId);
  const results = selectedRun?.results;
  const growth = results?.growth;
  const cost = results?.cost;

  if (!canRead) return <section className="page-section"><div className="page-heading"><div><div className="eyebrow">DECISION TOOL</div><h1>Scenario Lab</h1><p className="muted">Your workspace role does not have permission to view scenario analysis.</p></div></div></section>;

  return <section className="page-section">
    <div className="page-heading">
      <div><div className="eyebrow">VERSIONED WHAT-IF ANALYSIS</div><h1>Scenario Lab</h1><p className="muted">Explore how explicit assumptions change acquisition economics and operating costs. Results are simulations, not forecasts.</p></div>
      <span className="status-chip active">IMMUTABLE RUNS</span>
    </div>
    {error && <div className="form-error page-alert" role="alert">{error}</div>}
    {notice && <div className="success-message page-alert" role="status">{notice}</div>}

    {canWrite && <form className="scenario-builder" onSubmit={submit}>
      <div className="scenario-builder-head">
        <div><div className="eyebrow">NEW SIMULATION</div><h2>Choose a verified baseline</h2><p>Each run captures selected metric snapshots, assumptions, formula version and source lineage.</p></div>
        <span className="status-chip neutral">{baselines.growth.total} growth · {baselines.cost.total} cost baselines</span>
      </div>
      <div className="scenario-controls">
        <label>Scenario name<input required minLength={2} maxLength={160} value={draft.name} onChange={e => setDraft({ ...draft, name: e.target.value })} /></label>
        <label>GrowthPayback baseline<select required value={draft.growthMetricRunId} onChange={e => setDraft({ ...draft, growthMetricRunId: e.target.value })}><option value="">Choose a saved growth metric run</option>{baselines.growth.items.map(item => <option key={item.id} value={item.id}>{item.campaignName} · {item.acquisitionPeriodStart} – {item.acquisitionPeriodEnd} · {item.currency} · {dateTime(item.createdAt)}</option>)}</select></label>
        <label>Cost Intelligence baseline <span className="scenario-optional">optional</span><select value={draft.costMetricRunId} onChange={e => setDraft({ ...draft, costMetricRunId: e.target.value })}><option value="">No cost baseline</option>{baselines.cost.items.map(item => <option key={item.id} value={item.id}>{item.activityType} · {item.city || "All cities"} · {item.currency} · {item.periodStart} – {item.periodEnd}</option>)}</select></label>
      </div>
      <div className="scenario-baseline-hint">
        <span><strong>Growth baseline:</strong> {selectedGrowth ? money(selectedGrowth.attributedSpend, selectedGrowth.currency) + " spend · " + fmt(selectedGrowth.acquiredCustomerEquivalents) + " acquired equivalents · CAC " + money(selectedGrowth.customerAcquisitionCost, selectedGrowth.currency) : "Select a saved GrowthPayback run."}</span>
        <span><strong>Cost baseline:</strong> {selectedCost ? money(selectedCost.totalAttributableCost, selectedCost.currency) + " total · " + fmt(selectedCost.completedActivityCount) + " completed activities" : "Optional. Select a saved Cost Intelligence run to model operating costs."}</span>
        {selectedGrowth && selectedCost && selectedGrowth.currency !== selectedCost.currency && <span className="scenario-currency-warning">The baselines use different currencies. MarginOS does not perform FX conversion; growth and cost outputs stay separately denominated.</span>}
      </div>

      <div className="scenario-assumption-grid">
        <label>Marketing spend change (%)<input type="number" min="-100" max="1000" step="0.1" value={draft.marketingSpendChangePct} onChange={e => setDraft({ ...draft, marketingSpendChangePct: e.target.value })} /></label>
        <label>Acquisition volume change (%)<input type="number" min="-99" max="1000" step="0.1" value={draft.acquisitionVolumeChangePct} onChange={e => setDraft({ ...draft, acquisitionVolumeChangePct: e.target.value })} /></label>
        <label>Contribution per active customer change (%)<input type="number" min="-100" max="1000" step="0.1" value={draft.contributionPerActiveChangePct} onChange={e => setDraft({ ...draft, contributionPerActiveChangePct: e.target.value })} /></label>
        <label>Recorded retention change (percentage points)<input type="number" min="-100" max="100" step="0.1" value={draft.retentionChangePp} onChange={e => setDraft({ ...draft, retentionChangePp: e.target.value })} /></label>
        <label>Completed activity volume change (%)<input type="number" min="-100" max="1000" step="0.1" value={draft.activityVolumeChangePct} onChange={e => setDraft({ ...draft, activityVolumeChangePct: e.target.value })} /></label>
        <label>Cost per completed activity change (%)<input type="number" min="-100" max="1000" step="0.1" value={draft.costPerActivityChangePct} onChange={e => setDraft({ ...draft, costPerActivityChangePct: e.target.value })} /></label>
      </div>
      <div className="scenario-builder-foot"><span>Inputs are bounded. Retention is clamped to 0–100%. Cost outputs retain the selected cost baseline currency.</span><button className="button button-primary" type="submit" disabled={saving || loading || !draft.growthMetricRunId}>{saving ? "Calculating…" : "Calculate and save scenario"}</button></div>
    </form>}

    {!loading && !baselines.growth.total && <div className="empty-state large"><div className="empty-icon">◇</div><h2>A GrowthPayback baseline is required</h2><p>Calculate and save a cohort metric run in GrowthPayback first. A Cost Intelligence baseline can be attached as an additional independent comparison.</p><Link className="button button-secondary" to="/growth-payback">Open GrowthPayback</Link></div>}

    <div className="scenario-layout">
      <section className="data-panel scenario-runs">
        <div className="panel-head"><strong>Saved scenarios</strong><span className="status-chip neutral">{runs.total} runs</span></div>
        {loading ? <div className="table-state">Loading saved baselines and scenarios…</div> : !runs.items.length ? <div className="table-state">No scenario runs saved yet.</div> : <div className="scenario-run-list">
          {runs.items.map(run => <button type="button" className={"scenario-run-item" + (selectedRun?.id === run.id ? " selected" : "")} key={run.id} onClick={() => selectRun(run.id)}>
            <span className="scenario-run-name">{run.name}</span><small>{dateTime(run.createdAt)}</small>
            <span className="scenario-run-metrics"><span>CAC <strong>{run.growthCurrency ? money(run.projectedCac, run.growthCurrency) : fmt(run.projectedCac)}</strong></span><span>Contribution <strong>{run.growthCurrency ? money(run.projectedMonthlyContribution, run.growthCurrency) : fmt(run.projectedMonthlyContribution)}</strong></span></span>
          </button>)}
        </div>}
      </section>

      <section className="data-panel scenario-results">
        <div className="panel-head"><strong>Simulation results</strong>{selectedRun && <span className="status-chip active">{selectedRun.formulaVersion}</span>}</div>
        {!selectedRun ? <div className="table-state">Select a saved scenario or calculate a new one to inspect the comparison.</div> : !growth ? <div className="table-state">The saved run does not contain a readable growth result.</div> : <div className="scenario-result-body">
          <div className="scenario-result-heading"><div><div className="eyebrow">SAVED SCENARIO</div><h2>{selectedRun.name}</h2><p className="muted">{dateTime(selectedRun.createdAt)} · Run {shortId(selectedRun.id)}</p></div></div>
          <div className="scenario-assumption-summary">
            <AssumptionCard label="Marketing spend" value={selectedRun.assumptions.marketingSpendChangePct} />
            <AssumptionCard label="Acquisition volume" value={selectedRun.assumptions.acquisitionVolumeChangePct} />
            <AssumptionCard label="Contribution / active" value={selectedRun.assumptions.contributionPerActiveChangePct} />
            <AssumptionCard label="Retention" value={selectedRun.assumptions.retentionChangePp} suffix=" pp" />
            <AssumptionCard label="Activity volume" value={selectedRun.assumptions.activityVolumeChangePct} />
            <AssumptionCard label="Unit cost" value={selectedRun.assumptions.costPerActivityChangePct} />
          </div>
          <div className="scenario-comparison">
            <div className="section-heading"><div><div className="eyebrow">GROWTHPAYBACK</div><h2>Acquisition and contribution</h2></div><span className="status-chip neutral">{growth.currency}</span></div>
            <div className="table-wrap"><table><thead><tr><th>Metric</th><th>Baseline</th><th>Simulated</th></tr></thead><tbody>
              <MetricRow label="Attributed marketing spend" baseline={money(growth.baseline.attributedSpend, growth.currency)} projected={money(growth.projected.attributedSpend, growth.currency)} />
              <MetricRow label="Acquired customer equivalents" baseline={fmt(growth.baseline.acquiredCustomerEquivalents)} projected={fmt(growth.projected.acquiredCustomerEquivalents)} />
              <MetricRow label="Customer acquisition cost" baseline={money(growth.baseline.customerAcquisitionCost, growth.currency)} projected={money(growth.projected.customerAcquisitionCost, growth.currency)} />
              <MetricRow label="Monthly contribution per active customer" baseline={money(growth.baseline.monthlyContributionPerActiveCustomer, growth.currency)} projected={money(growth.projected.monthlyContributionPerActiveCustomer, growth.currency)} />
              <MetricRow label="Recorded retention" baseline={growth.baseline.recordedRetentionRate === null ? "—" : growth.baseline.recordedRetentionRate + "%"} projected={growth.projected.recordedRetentionRate === null ? "—" : growth.projected.recordedRetentionRate + "%"} />
              <MetricRow label="Monthly contribution" baseline={money(growth.baseline.weightedActiveContribution, growth.currency)} projected={money(growth.projected.monthlyContribution, growth.currency)} />
              <MetricRow label="CAC payback months" baseline={growth.baseline.cacPaybackMonths === null ? "—" : growth.baseline.cacPaybackMonths + " months"} projected={growth.projected.cacPaybackMonths === null ? "—" : growth.projected.cacPaybackMonths + " months"} />
            </tbody></table></div>
          </div>
          {cost && <div className="scenario-comparison">
            <div className="section-heading"><div><div className="eyebrow">COST INTELLIGENCE</div><h2>Operating cost sensitivity</h2></div><span className="status-chip neutral">{cost.currency}</span></div>
            <div className="table-wrap"><table><thead><tr><th>Metric</th><th>Baseline</th><th>Simulated</th></tr></thead><tbody>
              <MetricRow label="Completed activities" baseline={fmt(cost.baseCompletedActivityCount)} projected={fmt(cost.projectedCompletedActivityCount)} />
              <MetricRow label="Cost per completed activity" baseline={money(cost.baseCostPerCompletedActivity, cost.currency)} projected={money(cost.projectedCostPerCompletedActivity, cost.currency)} />
              <MetricRow label="Total attributable cost" baseline={money(cost.baseTotalAttributableCost, cost.currency)} projected={money(cost.projectedTotalAttributableCost, cost.currency)} />
              <MetricRow label="Total cost change" baseline="—" projected={money(cost.totalAttributableCostDelta, cost.currency)} />
            </tbody></table></div>
          </div>}
          <div className="scenario-lineage">
            <div className="eyebrow">SOURCE LINEAGE & REPRODUCIBILITY</div>
            <p><strong>Growth metric run:</strong> {selectedRun.sourceLineage.growthMetricRunId}</p>
            <p><strong>Cost metric run:</strong> {selectedRun.sourceLineage.costMetricRunId || "Not attached"}</p>
            <p><strong>Formula version:</strong> {selectedRun.formulaVersion}</p>
            <p><strong>Growth formula:</strong> {selectedRun.sourceLineage.growthFormulaVersion}</p>
            {selectedRun.sourceLineage.costFormulaVersion && <p><strong>Cost formula:</strong> {selectedRun.sourceLineage.costFormulaVersion}</p>}
            <p><strong>Simulation ID:</strong> {selectedRun.id}</p>
          </div>
        </div>}
      </section>
    </div>
    <div className="notice"><span className="notice-mark">i</span><div><strong>Interpretation boundary</strong><p>Scenario Lab applies deterministic percentage and percentage-point changes to saved metric snapshots. It does not infer causal effects, predict future outcomes, optimise actions, or establish that a proposed change will occur. Validate assumptions with authorised source data and business owners.</p></div></div>
  </section>;
}
