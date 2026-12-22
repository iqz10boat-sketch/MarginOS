import { createContext, useContext, useEffect, useMemo, useState } from "react";
import { api, setAccessToken } from "./api.js";

const AuthContext = createContext(null);
export function AuthProvider({ children }) {
  const [session, setSession] = useState(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let active = true;
    const onUnauthorized = () => { setAccessToken(null); if (active) setSession(null); };
    window.addEventListener("marginos:unauthorized", onUnauthorized);
    async function restore() {
      try {
        const refreshed = await api("/auth/refresh", { method: "POST" });
        setAccessToken(refreshed.accessToken);
        const me = await api("/auth/me");
        if (active) setSession({ accessToken: refreshed.accessToken, user: me.user, tenant: me.tenant });
      } catch {
        setAccessToken(null);
        if (active) setSession(null);
      } finally { if (active) setReady(true); }
    }
    restore();
    return () => { active = false; window.removeEventListener("marginos:unauthorized", onUnauthorized); };
  }, []);

  async function login(credentials) {
    const result = await api("/auth/login", { method: "POST", body: JSON.stringify(credentials) });
    setAccessToken(result.accessToken);
    setSession(result);
  }
  async function register(details) {
    const result = await api("/auth/register", { method: "POST", body: JSON.stringify(details) });
    setAccessToken(result.accessToken);
    setSession(result);
  }
  async function logout() {
    try { await api("/auth/logout", { method: "POST" }); }
    finally { setAccessToken(null); setSession(null); }
  }

  const value = useMemo(() => ({ session, ready, login, register, logout }), [session, ready]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
export function useAuth() {
  const value = useContext(AuthContext);
  if (!value) throw new Error("useAuth must be used inside AuthProvider");
  return value;
}
