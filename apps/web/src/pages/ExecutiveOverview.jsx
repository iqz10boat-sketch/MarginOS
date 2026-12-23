import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api.js";

const dateTime = value => value ? new Date(value).toLocaleString() : "—";
const display = value => value === null || value === undefined || value === "" ? "—" : String(value);
const money = (value, currency) => value === null || value === undefined ? "—" : (currency || "") + " " + value;
const titleCase = value => String(value || "").replaceAll("_"," ").replace(/\b\w/g, c => c.toUpperCase());

function Stat({ label, value, note }) {
  return <article className="overview-stat">
    <span>{label}</span><strong>{display(value)}</strong>{note && <small>{note}</small>}
  </article>;
}
function PanelHeading({ eyebrow, title, href, linkLabel = "Open module" }) {
  return <div className="overview-panel-heading">
    <div><div className="eyebrow">{eyebrow}</div><h2>{title}</h2></div>
    <Link to={href}>{linkLabel} ↗</Link>
  </div>;
}
function Empty({ children = "No records have been stored in this workspace yet." }) {
  return <div className="overview-empty">{children}</div>;
}
function SpendPanel({ data }) {
  return <section className="data-panel overview-panel">
    <PanelHeading eyebrow="FINANCE · SPENDGUARD" title="Invoice control" href="/spendguard"/>
    <div className="overview-inline-stats">
      <div><small>Active vendors</small><strong>{data.summary.activeVendors}</strong></div>
      <div><small>Open purchase orders</small><strong>{data.summary.openPurchaseOrders}</strong></div>
      <div><small>Submitted invoices</small><strong>{data.summary.submittedInvoices}</strong></div>
      <div><small>Open exceptions</small><strong>{data.summary.openInvoiceExceptions}</strong></div>
    </div>
    <div className="overview-subheading"><strong>Detected exposure by currency</strong><span>Exception evidence only · not confirmed loss</span></div>
    {data.exposureByCurrency.length ? <div className="overview-currency-list">
      {data.exposureByCurrency.map(item=><div key={item.currency}><span>{item.currency}</span><strong>{money(item.detectedExposure,item.currency)}</strong><small>{item.exceptionCount} exceptions</small></div>)}
    </div> : <Empty>No open invoice exceptions with a recorded exposure value.</Empty>}
    {data.latestExceptions.length>0 && <div className="overview-record-list">
      {data.latestExceptions.map(item=><div className="overview-record" key={item.id}>
        <span className={"severity-dot severity-"+item.severity}/>
        <div><strong>{item.vendorName} · {item.invoiceNumber}</strong><small>{item.code} · {item.severity} · {dateTime(item.createdAt)}</small></div>
        <b>{money(item.detectedExposure,item.currency)}</b>
      </div>)}
    </div>}
  </section>;
}
function OperationsPanel({ data }) {
  return <section className="data-panel overview-panel">
    <PanelHeading eyebrow="OPERATIONS · OPSRADAR" title="Operational health" href="/opsradar"/>
    <div className="overview-inline-stats">
      <div><small>Events recorded</small><strong>{data.summary.eventCount}</strong></div>
      <div><small>Open findings</small><strong>{data.summary.openExceptionCount}</strong></div>
      <div><small>Critical findings</small><strong>{data.summary.criticalExceptionCount}</strong></div>
    </div>
    <div className="overview-subheading"><strong>Open findings by severity</strong><span>Stored rule classifications</span></div>
    {data.openBySeverity.length ? <div className="overview-severity-list">
      {data.openBySeverity.map(item=><div key={item.severity}><span className={"severity-dot severity-"+item.severity}/><span>{titleCase(item.severity)}</span><strong>{item.count}</strong></div>)}
    </div> : <Empty>No open operational findings.</Empty>}
    {data.latestExceptions.length>0 && <div className="overview-record-list">
      {data.latestExceptions.map(item=><div className="overview-record" key={item.id}>
        <span className={"severity-dot severity-"+item.severity}/>
        <div><strong>{item.code} · {item.entityType} {item.entityId}</strong><small>{item.eventType} · priority {item.priorityScore} · {dateTime(item.createdAt)}</small></div>
        <Link to="/opsradar">Review</Link>
      </div>)}
    </div>}
  </section>;
}
function CostPanel({ data }) {
  return <section className="data-panel overview-panel">
    <PanelHeading eyebrow="UNIT ECONOMICS · COST INTELLIGENCE" title="Operating cost snapshots" href="/cost-intelligence"/>
    <div className="overview-inline-stats">
      <div><small>Activities</small><strong>{data.summary.activityCount}</strong></div>
      <div><small>Completed</small><strong>{data.summary.completedActivityCount}</strong></div>
      <div><small>Cost records</small><strong>{data.summary.costRecordCount}</strong></div>
      <div><small>Saved snapshots</small><strong>{data.summary.snapshotCount}</strong></div>
    </div>
    {data.latestSnapshots.length ? <div className="overview-snapshot-list">
      {data.latestSnapshots.map(item=><div className="overview-snapshot" key={item.id}>
        <div><strong>{titleCase(item.activityType)} · {item.city || "All cities"}</strong><small>{item.periodStart} – {item.periodEnd} · {item.formulaVersion}</small></div>
        <div><strong>{money(item.costPerCompletedActivity,item.currency)} <small>/ completed</small></strong><small>{money(item.totalAttributableCost,item.currency)} total</small></div>
      </div>)}
    </div> : <Empty>No saved cost metric snapshots yet. Calculate a period in Cost Intelligence to populate this section.</Empty>}
  </section>;
}
function GrowthPanel({ data }) {
  return <section className="data-panel overview-panel">
    <PanelHeading eyebrow="ACQUISITION · GROWTHPAYBACK" title="Growth performance snapshots" href="/growth-payback"/>
    <div className="overview-inline-stats">
      <div><small>Campaigns</small><strong>{data.summary.campaignCount}</strong></div>
      <div><small>Spend records</small><strong>{data.summary.spendRecordCount}</strong></div>
      <div><small>Acquisition events</small><strong>{data.summary.acquisitionEventCount}</strong></div>
      <div><small>Saved snapshots</small><strong>{data.summary.snapshotCount}</strong></div>
    </div>
    {data.latestSnapshots.length ? <div className="overview-snapshot-list">
      {data.latestSnapshots.map(item=><div className="overview-snapshot" key={item.id}>
        <div><strong>{item.campaignName}</strong><small>{item.channelName || "Uncategorised"} · {item.periodStart} – {item.periodEnd}</small></div>
        <div><strong>{money(item.customerAcquisitionCost,item.currency)} <small>CAC</small></strong><small>Payback {item.cacPaybackMonths === null ? "—" : item.cacPaybackMonths+" months"} · {item.formulaVersion}</small></div>
      </div>)}
    </div> : <Empty>No saved GrowthPayback snapshots yet. Calculate a campaign cohort to populate this section.</Empty>}
  </section>;
}
function ScenarioPanel({ data }) {
  return <section className="data-panel overview-panel">
    <PanelHeading eyebrow="WHAT-IF ANALYSIS · SCENARIO LAB" title="Recent scenarios" href="/scenario-lab"/>
    <div className="overview-count-line"><strong>{data.summary.runCount}</strong><span>immutable simulation runs</span></div>
    {data.latestRuns.length ? <div className="overview-record-list">
      {data.latestRuns.map(item=><div className="overview-record overview-record-tall" key={item.id}>
        <span className="overview-record-symbol">◇</span>
        <div><strong>{item.name}</strong><small>{item.formulaVersion} · {dateTime(item.createdAt)}</small>
          <small>Growth {item.growthCurrency || "—"} · CAC {money(item.projectedCac,item.growthCurrency)} · Cost {item.costCurrency || "—"} {money(item.projectedTotalCost,item.costCurrency)}</small>
        </div>
        <Link to="/scenario-lab">Inspect</Link>
      </div>)}
    </div> : <Empty>No saved scenarios yet.</Empty>}
    <p className="overview-interpretation">Scenario results are deterministic what-if calculations, not forecasts or causal estimates.</p>
  </section>;
}
function ImportsPanel({ data }) {
  return <section className="data-panel overview-panel">
    <PanelHeading eyebrow="DATA GOVERNANCE · IMPORTS" title="Import activity" href="/imports"/>
    <div className="overview-inline-stats">
      <div><small>Total batches</small><strong>{data.summary.totalBatches}</strong></div>
      <div><small>Ready to commit</small><strong>{data.summary.readyCount}</strong></div>
      <div><small>Needs review</small><strong>{data.summary.needsReviewCount}</strong></div>
      <div><small>Committed</small><strong>{data.summary.committedCount}</strong></div>
    </div>
    {data.latestBatches.length ? <div className="overview-record-list">
      {data.latestBatches.map(item=><div className="overview-record" key={item.id}>
        <span className={"import-status-dot import-"+item.status}/>
        <div><strong>{item.fileName}</strong><small>{titleCase(item.sourceType)} · {item.rowCount} rows · {item.invalidRowCount} invalid · {dateTime(item.createdAt)}</small></div>
        <span className={"status-chip "+(item.status==="committed"?"active":item.status==="ready"?"neutral":"planned")}>{titleCase(item.status)}</span>
      </div>)}
    </div> : <Empty>No import batches are visible to this role.</Empty>}
  </section>;
}

export default function ExecutiveOverview() {
  const [data,setData]=useState(null);
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState("");
  async function load() {
    setLoading(true);setError("");
    try { setData(await api("/overview")); }
    catch (err) { setError(err.message); }
    finally { setLoading(false); }
  }
  useEffect(()=>{load();},[]);
  const sections=data?.sections || {};
  const cards=[];
  if(sections.spend) cards.push({label:"Open invoice exceptions",value:sections.spend.summary.openInvoiceExceptions,href:"/spendguard",note:"Finance review"});
  if(sections.operations) cards.push({label:"Open operational findings",value:sections.operations.summary.openExceptionCount,href:"/opsradar",note:"OpsRadar"});
  if(sections.imports) cards.push({label:"Imports needing review",value:sections.imports.summary.needsReviewCount,href:"/imports",note:"Staged batches"});
  if(sections.cost) cards.push({label:"Cost snapshots",value:sections.cost.summary.snapshotCount,href:"/cost-intelligence",note:"Saved calculations"});
  return <section className="page-section executive-overview">
    <div className="overview-hero overview-hero-live">
      <div><div className="eyebrow light">MARGINOS · EXECUTIVE OVERVIEW</div><h1>See the evidence<br/>behind each decision.</h1>
        <p>One workspace view across finance, operations, unit economics and acquisition. Every number remains linked to its own domain records and metric definitions.</p>
        <div className="overview-hero-meta">{data?.generatedAt ? "Snapshot generated "+dateTime(data.generatedAt) : "Live tenant-scoped workspace summary"}</div>
      </div>
      <div className="hero-orbit"><div className="orbit-ring orbit-one"/><div className="orbit-ring orbit-two"/><div className="orbit-core">M</div><span className="orbit-node node-one">FIN</span><span className="orbit-node node-two">OPS</span><span className="orbit-node node-three">GRW</span></div>
    </div>
    {error&&<div className="form-error page-alert" role="alert">{error}<button className="button button-secondary" onClick={load}>Retry</button></div>}
    {loading&&!data&&<div className="overview-loading">Loading authorised workspace evidence…</div>}
    {data&&<>
      <div className="overview-stat-grid">{cards.map(card=><Link to={card.href} className="overview-stat-link" key={card.label}><Stat label={card.label} value={card.value} note={card.note}/></Link>)}</div>
      <div className="overview-section-heading"><div><div className="eyebrow">WORKSPACE SIGNALS</div><h2>Evidence by business domain</h2><p>Only sections your current role can read are included. Saved metric snapshots retain their original period, formula and currency.</p></div><button className="button button-secondary" onClick={load} disabled={loading}>{loading?"Refreshing…":"Refresh overview"}</button></div>
      <div className="overview-panels">
        {sections.spend&&<SpendPanel data={sections.spend}/>}
        {sections.operations&&<OperationsPanel data={sections.operations}/>}
        {sections.cost&&<CostPanel data={sections.cost}/>}
        {sections.growth&&<GrowthPanel data={sections.growth}/>}
        {sections.scenarios&&<ScenarioPanel data={sections.scenarios}/>}
        {sections.imports&&<ImportsPanel data={sections.imports}/>}
      </div>
      <div className="notice"><span className="notice-mark">i</span><div><strong>Interpretation boundary</strong><p>Open exceptions are review queues, not confirmed financial loss. Detected exposure is separated by currency. Cost and growth figures come from saved formula-versioned snapshots. Scenario results are simulations; no cross-currency totals, forecasts, causal claims or inferred company-wide savings are produced here.</p></div></div>
    </>}
  </section>;
}
