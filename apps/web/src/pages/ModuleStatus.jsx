import { Link } from "react-router-dom";

const roadmap = [
  { name: "SpendGuard", path: "/spendguard", status: "ACTIVE", description: "Vendor, purchase order, goods receipt, invoice and evidence-backed reconciliation workflows." },
  { name: "Credit Notes", path: "/credit-notes", status: "ACTIVE", description: "Draft and post invoice credits with quantity controls, immutability and reconciliation impact." },
  { name: "Cost Intelligence", path: "/cost-intelligence", status: "ACTIVE", description: "Source-identified activity and cost records, budgets and saved unit-cost metrics." },
  { name: "OpsRadar", path: "/opsradar", status: "ACTIVE", description: "Operational event correlation, deterministic SLA/failure exceptions and human review." },
  { name: "GrowthPayback", path: "/growth-payback", status: "ACTIVE", description: "Attributed acquisition cohorts, CAC, contribution, recorded retention and payback." },
  { name: "Scenario Lab", path: "/scenario-lab", status: "ACTIVE", description: "Deterministic sensitivity analysis against immutable growth and cost baselines." },
  { name: "Audit Log", path: "/audit", status: "ACTIVE", description: "Read-only, tenant-scoped and append-only governance event history." },
  { name: "Data Imports", path: "/imports", status: "ACTIVE", description: "Staged CSV validation and atomic ingestion into cost, growth and operations records." },
  { name: "Reports", path: "/reports", status: "ACTIVE", description: "Immutable finance, growth, operations and workspace report snapshots." },
  { name: "Settings", path: "/settings", status: "ACTIVE", description: "Workspace profile and tenant-scoped member role/status administration." },
  { name: "Evidence Copilot", path: "/copilot", status: "ACTIVE", description: "Fixed, permission-checked, read-only evidence queries with source citations and query audit." },
];

export default function ModuleStatus({ overview = false, title }) {
  if (!overview) return <section className="page-section">
    <div className="page-heading"><div><div className="eyebrow">DECISION MODULE</div><h1>{title}</h1><p className="muted">This module is not enabled in the current delivery milestone.</p></div><span className="status-chip planned">PLANNED</span></div>
    <div className="empty-state large"><div className="empty-icon">◇</div><h2>Under active development</h2><p>We will connect this module to verified source records and tested business calculations before showing operational metrics here.</p><Link className="button button-secondary" to="/">View delivery overview</Link></div>
  </section>;

  return <section className="page-section">
    <div className="overview-hero"><div><div className="eyebrow light">GROWTH · OPERATIONS · FINANCE</div><h1>Decisions grounded in<br />operational evidence.</h1><p>MarginOS connects spend, service activity and customer outcomes to help teams understand where performance changes — and why.</p><Link to="/spendguard" className="button button-light">Open SpendGuard <span>→</span></Link></div><div className="hero-orbit"><div className="orbit-ring orbit-one" /><div className="orbit-ring orbit-two" /><div className="orbit-core">M</div><span className="orbit-node node-one">FIN</span><span className="orbit-node node-two">OPS</span><span className="orbit-node node-three">GRW</span></div></div>
    <div className="section-heading"><div><div className="eyebrow">PLATFORM DELIVERY</div><h2>Intelligence modules</h2><p className="muted">Live capabilities are separated from modules still in implementation.</p></div><span className="source-note"><i /> No synthetic or company data loaded</span></div>
    <div className="module-grid">{roadmap.map((item, index) => <article className={"module-card " + (item.status === "ACTIVE" ? "module-active" : "")} key={item.name}><div className="module-card-top"><span className="module-number">0{index + 1}</span><span className={"status-chip " + (item.status === "ACTIVE" ? "active" : "planned")}>{item.status}</span></div><h3>{item.name}</h3><p>{item.description}</p>{item.status === "ACTIVE" ? <Link to={item.path} className="card-link">Open module <span>→</span></Link> : <span className="card-foot">Implementation milestone pending</span>}</article>)}</div>
    <div className="notice"><span className="notice-mark">i</span><div><strong>Data integrity policy</strong><p>Executive metrics remain blank until source records are imported. Synthetic demonstration data will be labelled separately and never presented as actual customer savings or company performance.</p></div></div>
  </section>;
}
