let accessToken = null;
let refreshInFlight = null;

export function setAccessToken(token) { accessToken = token; }
export function getAccessToken() { return accessToken; }

function cookie(name) {
  const item = document.cookie.split("; ").find((part) => part.startsWith(name + "="));
  return item ? decodeURIComponent(item.slice(name.length + 1)) : "";
}
function requestPath(path) { return path.startsWith("/api") ? path : "/api/v1" + path; }

async function refreshAccessToken() {
  const csrf = cookie("marginos_csrf");
  const response = await fetch("/api/v1/auth/refresh", {
    method: "POST", credentials: "include",
    headers: csrf ? { "X-CSRF-Token": csrf } : {}
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error?.message || "Session expired");
  accessToken = body.data.accessToken;
  return accessToken;
}

export async function api(path, options = {}) {
  const url = requestPath(path);
  const method = (options.method || "GET").toUpperCase();
  const headers = new Headers(options.headers || {});
  if (options.body && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  if (accessToken) headers.set("Authorization", "Bearer " + accessToken);
  if (["POST", "PUT", "PATCH", "DELETE"].includes(method)) {
    const csrf = cookie("marginos_csrf");
    if (csrf) headers.set("X-CSRF-Token", csrf);
  }

  const send = () => fetch(url, { ...options, method, headers, credentials: "include" });
  let response = await send();
  const isAuthEndpoint = url.includes("/auth/login") || url.includes("/auth/register") || url.includes("/auth/refresh") || url.includes("/auth/logout");
  if (response.status === 401 && !isAuthEndpoint) {
    try {
      if (!refreshInFlight) refreshInFlight = refreshAccessToken().finally(() => { refreshInFlight = null; });
      await refreshInFlight;
      headers.set("Authorization", "Bearer " + accessToken);
      response = await send();
    } catch {
      accessToken = null;
      window.dispatchEvent(new Event("marginos:unauthorized"));
    }
  }

  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(body.error?.message || "Request failed");
    error.status = response.status;
    error.code = body.error?.code;
    error.details = body.error?.details;
    throw error;
  }
  return body.data;
}
