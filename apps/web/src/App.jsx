import { Navigate, Route, Routes } from "react-router-dom";
import { useAuth } from "./auth.jsx";
import Login from "./pages/Login.jsx";
import Shell from "./pages/Shell.jsx";
import SpendGuard from "./pages/SpendGuard.jsx";
import CreditNotes from "./pages/CreditNotes.jsx";
import OpsRadar from "./pages/OpsRadar.jsx";
import CostIntelligence from "./pages/CostIntelligence.jsx";
import GrowthPayback from "./pages/GrowthPayback.jsx";
import ScenarioLab from "./pages/ScenarioLab.jsx";
import AuditLog from "./pages/AuditLog.jsx";
import DataImports from "./pages/DataImports.jsx";
import Reports from "./pages/Reports.jsx";
import EvidenceCopilot from "./pages/EvidenceCopilot.jsx";
import Settings from "./pages/Settings.jsx";
import ModuleStatus from "./pages/ModuleStatus.jsx";

function Protected({ children }) {
  const { session, ready } = useAuth();
  if (!ready) return <div className="boot"><div className="boot-mark">M</div><span>Loading MarginOS workspace</span></div>;
  return session ? children : <Navigate to="/login" replace />;
}
export default function App() {
  const { session } = useAuth();
  return <Routes>
    <Route path="/login" element={session ? <Navigate to="/" replace /> : <Login />} />
    <Route path="/" element={<Protected><Shell /></Protected>}>
      <Route index element={<ModuleStatus overview />} />
      <Route path="spendguard" element={<SpendGuard />} />
      <Route path="credit-notes" element={<CreditNotes />} />
      <Route path="cost-intelligence" element={<CostIntelligence />} />
      <Route path="opsradar" element={<OpsRadar />} />
      <Route path="growth-payback" element={<GrowthPayback />} />
      <Route path="scenario-lab" element={<ScenarioLab />} />
      <Route path="copilot" element={<EvidenceCopilot />} />
      <Route path="imports" element={<DataImports />} />
      <Route path="reports" element={<Reports />} />
      <Route path="audit" element={<AuditLog />} />
      <Route path="settings" element={<Settings />} />
    </Route>
    <Route path="*" element={<Navigate to="/" replace />} />
  </Routes>;
}
