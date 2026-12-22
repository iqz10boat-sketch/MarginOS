import { NavLink, Outlet, useLocation } from "react-router-dom";
import { useAuth } from "../auth.jsx";

const groups = [
  { label: "WORKSPACE", items: [
    ["Overview", "/", "◫"], ["SpendGuard", "/spendguard", "◈"], ["Cost Intelligence", "/cost-intelligence", "⌁"], ["OpsRadar", "/opsradar", "⌖"], ["GrowthPayback", "/growth-payback", "↗"]
  ]},
  { label: "DECISION TOOLS", items: [
    ["Scenario Lab", "/scenario-lab", "◇"], ["Evidence Copilot", "/copilot", "✳"]
  ]},
  { label: "GOVERNANCE", items: [
    ["Data Imports", "/imports", "⇧"], ["Reports", "/reports", "▤"], ["Audit Log", "/audit", "≡"], ["Settings", "/settings", "⚙"]
  ]}
];

export default function Shell() {
  const { session, logout } = useAuth();
  const location = useLocation();
  const title = groups.flatMap((group) => group.items).find((item) => item[1] === location.pathname)?.[0] || "Overview";
  const displayName = session?.user?.displayName || session?.user?.email || "Workspace user";
  return <div className="app-frame">
    <aside className="sidebar">
      <div className="sidebar-brand"><span className="brand-symbol">M</span><span>MarginOS</span><span className="brand-tag">BETA</span></div>
      <div className="workspace-switch"><div className="workspace-avatar">{(session?.tenant?.id || "W").slice(0, 1).toUpperCase()}</div><div><strong>My workspace</strong><small>{session?.tenant?.role?.replaceAll("_", " ")}</small></div><span className="workspace-chevron">⌄</span></div>
      <nav className="side-nav" aria-label="Main navigation">
        {groups.map((group) => <div className="nav-group" key={group.label}><div className="nav-label">{group.label}</div>{group.items.map(([label, path, icon]) => <NavLink key={path} to={path} end={path === "/"} className={({ isActive }) => "nav-link" + (isActive ? " active" : "")}><span className="nav-icon">{icon}</span><span>{label}</span>{path === "/spendguard" && <span className="nav-state" />}</NavLink>)}</div>)}
      </nav>
      <div className="sidebar-bottom"><div className="environment-pill"><span /> Synthetic data not loaded</div><div className="profile-row"><div className="profile-avatar">{displayName.slice(0, 1).toUpperCase()}</div><div className="profile-copy"><strong>{displayName}</strong><small>{session?.user?.email}</small></div><button className="icon-button" title="Sign out" aria-label="Sign out" onClick={logout}>↗</button></div></div>
    </aside>
    <main className="main-area">
      <header className="topbar"><div className="breadcrumbs"><span>MarginOS</span><span>/</span><strong>{title}</strong></div><div className="topbar-right"><span className="secure-indicator"><i /> Secure session</span><button className="help-button" onClick={() => window.open("https://github.com/iqz10boat-sketch/MarginOS", "_blank", "noopener,noreferrer")}>Documentation ↗</button></div></header>
      <div className="page-content"><Outlet /></div>
    </main>
  </div>;
}
