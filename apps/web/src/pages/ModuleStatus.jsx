import { Link } from "react-router-dom";

const roadmap = [
  { name: "SpendGuard", path: "/spendguard", status: "AVAILABLE", description: "Vendor records, purchase orders, goods receipts, invoices and evidence-backed reconciliation." },
  { name: "Cost Intelligence", path: "/cost-intelligence", status: "AVAILABLE", description: "Activity-linked operating costs, unit economics, budgets and source-lineage snapshots." },
  { name: "OpsRadar", path: "/opsradar", status: "AVAILABLE", description: "Normalized operational events, deterministic exception correlation and human review." },
  { name: "GrowthPayback", path: "/growth-payback", status: "AVAILABLE", description: "Campaign spend, attributed acquisitions, observed contribution and CAC/payback snapshots." },
  { name: "Scenario Lab", path: "/scenario-lab", status: "AVAILABLE", description: "Reproducible what-if simulations from immutable GrowthPayback and Cost Intelligence baselines." },
  { name: "Evidence Copilot", path: "/copilot", status: "AVAILABLE", description: "Role-gated, read-only evidence queries with traceable source records and explicit calculation boundaries." },
  { name: "Data Imports", path: "/imports", status: "AVAILABLE", description: "Staged CSV validation, row-level error preview and atomic ingestion through existing domain services." },
  { name: "Reports", path: "/reports", status: "AVAILABLE", description: "SpendGuard review register, detected exposure by currency, reconciliation coverage and CSV export." },
  { name: "Audit Log", path: "/audit", status: "AVAILABLE", description: "Role-protected, read-only, searchable append-only business action history." },
  { name: "Workspace Administration", path: "/settings", status: "PLANNED", description: "Membership, invitations, access policy and workspace controls." }
];

export default function ModuleStatus({ overview = false, title }) {
  if (!overview) return <section className="page-section">
    <div className="page-heading"><div><div className="eyebrow">DECISION MODULE</div><h1>{title}</h1><p className="muted">This module is not enabled in the current delivery milestone.</p></div><span className="status-chip planned">PLANNED</span></div>
    <div className="empty-state large"><div className="empty-icon">◇</div><h2>Under active development</h2><p>We will connect this module to verified source records and tested workflows before showing operational metrics here.</p><Link className="button button-secondary" to="/">View delivery overview</Link></div>
  </section>;

  return <section className="page-section">
    <div className="overview-hero"><div><div className="eyebrow light">GROWTH · OPERATIONS · FINANCE</div><h1>Decisions grounded in<br />operational evidence.</h1><p>MarginOS connects spend, service activity and customer outcomes to help teams understand where performance changes — and why.</p><Link to="/spendguard" className="button button-light">Open SpendGuard <span>→</span></Link></div><div className="hero-orbit"><div className="orbit-ring orbit-one" /><div className="orbit-ring orbit-two" /><div className="orbit-core">M</div><span className="orbit-node node-one">FIN</span><span className="orbit-node node-two">OPS</span><span className="orbit-node node-three">GRW</span></div></div>
    <div className="section-heading"><div><div className="eyebrow">PLATFORM DELIVERY</div><h2>Intelligence modules</h2><p className="muted">Available engineering slices are separated from planned capabilities. Availability is not production certification.</p></div><span className="source-note"><i /> No synthetic or company data loaded</span></div>
    <div className="module-grid">{roadmap.map((item, index) => {
      const available = item.status === "AVAILABLE";
      return <article className={"module-card " + (available ? "module-active" : "")} key={item.name}>
        <div className="module-card-top"><span className="module-number">{String(index + 1).padStart(2, "0")}</span><span className={"status-chip " + (available ? "active" : "planned")}>{item.status}</span></div>
        <h3>{item.name}</h3><p>{item.description}</p>
        {available ? <Link to={item.path} className="card-link">Open module <span>→</span></Link> : <span className="card-foot">Implementation milestone pending</span>}
      </article>;
    })}</div>
    <div className="notice"><span className="notice-mark">i</span><div><strong>Data integrity policy</strong><p>Executive metrics remain blank until authorised source records are connected. Synthetic demonstration data will be labelled separately and never presented as actual customer savings or company performance. Complete security, privacy, operational and pilot gates before real financial data is used.</p></div></div>
  </section>;
}
