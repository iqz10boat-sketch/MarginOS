import { useState } from "react";
import { useAuth } from "../auth.jsx";

export default function Login() {
  const { login, register } = useAuth();
  const [mode, setMode] = useState("login");
  const [form, setForm] = useState({ organisationName: "", email: "", password: "" });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const update = (event) => setForm((current) => ({ ...current, [event.target.name]: event.target.value }));
  async function submit(event) {
    event.preventDefault();
    setError(""); setBusy(true);
    try {
      if (mode === "register") await register(form);
      else await login({ email: form.email, password: form.password });
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }
  return <main className="auth-screen">
    <section className="auth-visual">
      <div className="brand-lockup"><span className="brand-symbol">M</span><span>MarginOS</span></div>
      <div className="auth-copy">
        <div className="eyebrow light">GROWTH · OPERATIONS · FINANCE</div>
        <h1>See the economics behind every operation.</h1>
        <p>Connect operational activity to financial outcomes, investigate exceptions with evidence, and make decisions with confidence.</p>
      </div>
      <div className="auth-visual-foot"><span className="pulse-dot" /> Decision intelligence for complex businesses</div>
    </section>
    <section className="auth-panel">
      <div className="auth-panel-inner">
        <div className="eyebrow">SECURE WORKSPACE ACCESS</div>
        <h2>{mode === "login" ? "Welcome back" : "Create your workspace"}</h2>
        <p className="muted">{mode === "login" ? "Sign in to continue to your organisation." : "Start with a private workspace for your team."}</p>
        <form className="auth-form" onSubmit={submit}>
          {mode === "register" && <label>Organisation name<input name="organisationName" value={form.organisationName} onChange={update} required minLength={2} maxLength={120} placeholder="Acme Operations" /></label>}
          <label>Work email<input name="email" type="email" value={form.email} onChange={update} required autoComplete="username" placeholder="you@company.com" /></label>
          <label>Password<input name="password" type="password" value={form.password} onChange={update} required minLength={mode === "register" ? 12 : 1} autoComplete={mode === "login" ? "current-password" : "new-password"} placeholder={mode === "register" ? "At least 12 characters" : "Enter your password"} /></label>
          {error && <div className="form-error" role="alert">{error}</div>}
          <button className="button button-primary button-full" disabled={busy}>{busy ? "Please wait…" : mode === "login" ? "Sign in" : "Create workspace"} <span aria-hidden="true">→</span></button>
        </form>
        <div className="auth-switch">{mode === "login" ? "New to MarginOS?" : "Already have a workspace?"} <button className="text-button" onClick={() => { setMode(mode === "login" ? "register" : "login"); setError(""); }}>{mode === "login" ? "Create an account" : "Sign in"}</button></div>
        <div className="auth-security"><span>◈</span> Protected workspace · Session-based access</div>
      </div>
    </section>
  </main>;
}
