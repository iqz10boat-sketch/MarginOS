import { useEffect, useMemo, useState } from "react";
import { api } from "../api.js";
import { useAuth } from "../auth.jsx";

const empty = { items: [], total: 0 };
const initial = {
  name: "Base case — controlled changes",
  growthMetricRunId: "",
  costMetricRunId: "",
  marketingSpendChangePct: 0,
  acquisitionVolumeChangePct: 0,
  contributionPerActiveChangePct: 0,
  retentionChangePp: 0,
  activityVolumeChangePct: 0,
  costPerActivityChangePct: 0
};
const money = (value, currency) => value === null || value === undefined ? "—" : currency + " " + value;
const display = (value, suffix = "") => value === null || value === undefined ? "—" : value + suffix;
const dateTime = value => value ? new Date(value).toLocaleString() : "—";

function Metric({ label, value, note }) {
  return <div className="scenario-metric"><small>{label}</small><strong>{value}</strong>{note && <span>{note}</span>}</div>;
}
function ChangeField({ label, value, onChange, min = -100, max = 1000, suffix = "%" }) {
  return <label className="scenario-field">{label}
    <div className="scenario-input-wrap"><input type="number" step="0.1" min={min} max={max} value={value} onChange={event => onChange(Number(event.target.value))}/><span>{suffix}</span></div>
  </label>;
}

export default function ScenarioLab() {
  const { session } = useAuth();
  const canWrite = ["tenant_owner", "platform_admin", "finance_admin", "operations_manager"].includes(session?.tenant?.role);
  const [growthRuns, setGrowthRuns] = useState(empty);
  const [costRuns, setCostRuns] = useState(empty);
  const [history, setHistory] = useState(empty);
  const [draft, setDraft] = useState(initial);
  const [selected, setSelected] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function load() {
    setLoading(true);
    setError("");
    try {
      const [growth, costs, runs] = await Promise.all([
        api("/growth/metrics/runs?page=1&limit=100"),
        api("/costs/metrics/runs?page=1&limit=100"),
        api("/scenarios/runs?page=1&limit=50")
      ]);
      setGrowthRuns(growth);
      setCostRuns(costs);
      setHistory(runs);
      setDraft(current => ({
        ...current,
        growthMetricRunId: current.growthMetricRunId || growth.items[0]?.id || "",
        costMetricRunId: current.costMetricRunId || ""
      }));
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { load(); }, []);

  const growthBaseline = useMemo(
    () => growthRuns.items.find(item => item.id === draft.growthMetricRunId) || null,
    [growthRuns, draft.growthMetricRunId]
  );
  const costBaseline = useMemo(
    () => costRuns.items.find(item => item.id === draft.costMetricRunId) || null,
    [costRuns, draft.costMetricRunId]
  );

  function setField(key, value) {
    setDraft(current => ({ ...current, [key]: value }));
  }

  async function calculate(event) {
    event.preventDefault();
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const result = await api("/scenarios/runs", {
        method: "POST",
        body: JSON.stringify({
          ...draft,
          costMetricRunId: draft.costMetricRunId || null
        })
      });
      setSelected(result);
      setNotice("Scenario calculated and saved as an immutable, reproducible snapshot.");
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function openRun(id) {
    setError("");
    try {
      const result = await api("/scenarios/runs/" + id);
      setSelected(result);
    } catch (err) {
      setError(err.message);
    }
  }

  const result = selected?.results || selected;
  const growth = result?.growth;
  const cost = result?.cost;
  const assumptions = result?.assumptions || selected?.assumptions;
  const sourceLineage = result?.sourceLineage || selected?.source_lineage;

  return <section className="page-section">
    <div className="page-heading">
      <div><div className="eyebrow">REPRODUCIBLE WHAT-IF ANALYSIS</div><h1>Scenario Lab</h1><p className="muted">Explore controlled changes against saved GrowthPayback and Cost Intelligence baselines.</p></div>
      <button className="button button-secondary" onClick={load}>↻ Refresh baselines</button>
    </div>

    <div className="module-summary">
      <div><span className="summary-label">GROWTH BASELINES</span><strong>{loading ? "—" : growthRuns.total}</strong><small>Immutable GrowthPayback metric runs</small></div>
      <div><span className="summary-label">COST BASELINES</span><strong>{loading ? "—" : costRuns.total}</strong><small>Immutable Cost Intelligence runs</small></div>
      <div><span className="summary-label">SAVED SCENARIOS</span><strong>{loading ? "—" : history.total}</strong><small>Versioned calculation snapshots</small></div>
    </div>

    {error && <div className="form-error page-alert" role="alert">{error}</div>}
    {notice && <div className="success-message page-alert" role="status">{notice}</div>}

    <form className="data-panel scenario-builder" onSubmit={calculate}>
      <div className="panel-head scenario-panel-head"><div><div className="eyebrow">SCENARIO INPUTS</div><h2>Build a decision case</h2><p className="muted">Start with saved evidence. Change assumptions; never overwrite the baseline.</p></div><span className="status-chip neutral">DETERMINISTIC MODEL</span></div>
      <div className="scenario-form-body">
        <div className="scenario-baselines">
          <label className="scenario-field">Scenario name<input required minLength={2} maxLength={160} value={draft.name} onChange={event => setField("name", event.target.value)}/></label>
          <label className="scenario-field">GrowthPayback baseline
            <select required value={draft.growthMetricRunId} onChange={event => setField("growthMetricRunId", event.target.value)}>
              <option value="">Choose a saved growth metric</option>
              {growthRuns.items.map(item => <option key={item.id} value={item.id}>{item.campaign_name} · {item.currency} · {item.acquisition_period_start} – {item.acquisition_period_end} · CAC {item.customer_acquisition_cost ?? "—"}</option>)}
            </select>
          </label>
          <label className="scenario-field">Cost Intelligence baseline <span className="optional-tag">Optional</span>
            <select value={draft.costMetricRunId} onChange={event => setField("costMetricRunId", event.target.value)}>
              <option value="">No cost baseline</option>
              {costRuns.items.map(item => <option key={item.id} value={item.id}>{item.activity_type} · {item.currency} · {item.period_start} – {item.period_end} · unit {item.cost_per_completed_activity ?? "—"}</option>)}
            </select>
          </label>
        </div>

        {growthBaseline && <div className="scenario-baseline-summary">
          <div><small>GROWTH BASELINE</small><strong>{growthBaseline.campaign_name}</strong></div>
          <div><small>ATTRIBUTED SPEND</small><strong>{money(growthBaseline.attributed_spend, growthBaseline.currency)}</strong></div>
          <div><small>ACQUIRED EQUIVALENTS</small><strong>{growthBaseline.acquired_customer_equivalents ?? "—"}</strong></div>
          <div><small>BASE CAC</small><strong>{money(growthBaseline.customer_acquisition_cost, growthBaseline.currency)}</strong></div>
        </div>}
        {costBaseline && <div className="scenario-baseline-summary cost-baseline-summary">
          <div><small>COST BASELINE</small><strong>{costBaseline.activity_type}</strong></div>
          <div><small>COMPLETED ACTIVITIES</small><strong>{costBaseline.completed_activity_count}</strong></div>
          <div><small>COST / ACTIVITY</small><strong>{money(costBaseline.cost_per_completed_activity, costBaseline.currency)}</strong></div>
          <div><small>TOTAL COST</small><strong>{money(costBaseline.total_attributable_cost, costBaseline.currency)}</strong></div>
        </div>}

        <div className="scenario-assumption-section">
          <div><div className="eyebrow">CUSTOMER GROWTH ASSUMPTIONS</div><p className="muted">Apply to the selected campaign cohort baseline.</p></div>
          <div className="scenario-assumption-grid">
            <ChangeField label="Marketing spend change" value={draft.marketingSpendChangePct} onChange={value => setField("marketingSpendChangePct", value)}/>
            <ChangeField label="Acquisition volume change" value={draft.acquisitionVolumeChangePct} onChange={value => setField("acquisitionVolumeChangePct", value)} min={-99} />
            <ChangeField label="Contribution per active customer" value={draft.contributionPerActiveChangePct} onChange={value => setField("contributionPerActiveChangePct", value)}/>
            <ChangeField label="Retention change" value={draft.retentionChangePp} onChange={value => setField("retentionChangePp", value)} min={-100} max={100} suffix="pp"/>
          </div>
        </div>

        <div className="scenario-assumption-section">
          <div><div className="eyebrow">OPERATING COST ASSUMPTIONS</div><p className="muted">Used only when a Cost Intelligence baseline is selected.</p></div>
          <div className="scenario-assumption-grid">
            <ChangeField label="Completed activity volume change" value={draft.activityVolumeChangePct} onChange={value => setField("activityVolumeChangePct", value)}/>
            <ChangeField label="Cost per completed activity change" value={draft.costPerActivityChangePct} onChange={value => setField("costPerActivityChangePct", value)}/>
          </div>
        </div>
        <div className="scenario-form-footer"><span className="muted">Every calculation saves the selected baseline IDs, formula version and assumptions.</span><button className="button button-primary" disabled={!canWrite || saving || !draft.growthMetricRunId}>{saving ? "Calculating…" : "Calculate and save scenario"}</button></div>
      </div>
    </form>

    {selected && growth && <div className="data-panel scenario-results">
      <div className="panel-head scenario-panel-head"><div><div className="eyebrow">SAVED SCENARIO · {result.formulaVersion || selected.formula_version}</div><h2>{selected.name}</h2><p className="muted">Created {dateTime(selected.createdAt || selected.created_at)}</p></div><span className="status-chip active">SNAPSHOT SAVED</span></div>
      <div className="scenario-result-body">
        <h3>Growth and customer economics <span>{growth.currency}</span></h3>
        <div className="scenario-comparison">
          <div className="scenario-comparison-head"><span>METRIC</span><span>BASELINE</span><span>PROJECTED</span></div>
          <div><span>Attributed spend</span><strong>{money(growth.baseline.attributedSpend, growth.currency)}</strong><strong>{money(growth.projected.attributedSpend, growth.currency)}</strong></div>
          <div><span>Acquired customer equivalents</span><strong>{display(growth.baseline.acquiredCustomerEquivalents)}</strong><strong>{display(growth.projected.acquiredCustomerEquivalents)}</strong></div>
          <div><span>Customer acquisition cost</span><strong>{money(growth.baseline.customerAcquisitionCost, growth.currency)}</strong><strong>{money(growth.projected.customerAcquisitionCost, growth.currency)}</strong></div>
          <div><span>Monthly contribution / active customer</span><strong>{money(growth.baseline.monthlyContributionPerActiveCustomer, growth.currency)}</strong><strong>{money(growth.projected.monthlyContributionPerActiveCustomer, growth.currency)}</strong></div>
          <div><span>Recorded retention assumption</span><strong>{display(growth.baseline.recordedRetentionRate, "%")}</strong><strong>{display(growth.projected.recordedRetentionRate, "%")}</strong></div>
          <div><span>Projected active equivalents</span><strong>—</strong><strong>{display(growth.projected.activeCustomerEquivalents)}</strong></div>
          <div><span>Projected monthly contribution</span><strong>{money(growth.baseline.weightedActiveContribution, growth.currency)}</strong><strong>{money(growth.projected.monthlyContribution, growth.currency)}</strong></div>
          <div><span>CAC payback</span><strong>—</strong><strong>{display(growth.projected.cacPaybackMonths, " months")}</strong></div>
          <div><span>Monthly contribution delta</span><strong>—</strong><strong>{money(growth.projected.monthlyContributionDelta, growth.currency)}</strong></div>
        </div>
        {cost && <>
          <h3>Operating cost scenario <span>{cost.currency}</span></h3>
          <div className="scenario-comparison">
            <div className="scenario-comparison-head"><span>METRIC</span><span>BASELINE</span><span>PROJECTED</span></div>
            <div><span>Completed activity volume</span><strong>{display(cost.baseCompletedActivityCount)}</strong><strong>{display(cost.projectedCompletedActivityCount)}</strong></div>
            <div><span>Cost per completed activity</span><strong>{money(cost.baseCostPerCompletedActivity, cost.currency)}</strong><strong>{money(cost.projectedCostPerCompletedActivity, cost.currency)}</strong></div>
            <div><span>Total attributable cost</span><strong>{money(cost.baseTotalAttributableCost, cost.currency)}</strong><strong>{money(cost.projectedTotalAttributableCost, cost.currency)}</strong></div>
            <div><span>Total cost delta</span><strong>—</strong><strong>{money(cost.totalAttributableCostDelta, cost.currency)}</strong></div>
          </div>
        </>}
        <details className="ops-evidence"><summary>Assumptions, formula version and baseline lineage</summary><pre>{JSON.stringify({assumptions, formulaVersion: result.formulaVersion || selected.formula_version, sourceLineage}, null, 2)}</pre></details>
      </div>
    </div>}

    <div className="data-panel scenario-history">
      <div className="panel-head"><div><div className="eyebrow">REPRODUCIBILITY</div><h2>Saved scenarios</h2></div><button className="button button-secondary button-small" onClick={load}>↻ Refresh</button></div>
      <div className="table-wrap"><table><thead><tr><th>SCENARIO</th><th>FORMULA</th><th>PROJECTED CAC</th><th>PROJECTED MONTHLY CONTRIBUTION</th><th>SAVED</th><th></th></tr></thead><tbody>
        {history.items.map(item => <tr key={item.id}><td><strong>{item.name}</strong></td><td>{item.formula_version}</td><td>{money(item.projected_cac, item.growth_currency)}</td><td>{money(item.projected_monthly_contribution, item.growth_currency)}</td><td>{dateTime(item.created_at)}</td><td><button className="table-action" onClick={() => openRun(item.id)}>View</button></td></tr>)}
      </tbody></table>{!history.items.length && <div className="table-state">No saved scenarios yet. Select a baseline and calculate your first case.</div>}</div>
      <div className="panel-foot"><span>Immutable snapshots · Versioned formulas · Source metric lineage</span><span>Deterministic model · No predictive AI</span></div>
    </div>

    <div className="notice"><span className="notice-mark">i</span><div><strong>Scenario interpretation</strong><p>Projections are arithmetic sensitivity analyses based on the selected saved snapshots and explicit assumptions. They are not forecasts, causal estimates or guaranteed savings. Baseline currencies are kept separate; the module performs no FX conversion. Scenario runs never change the underlying source metrics.</p></div></div>
  </section>;
}
