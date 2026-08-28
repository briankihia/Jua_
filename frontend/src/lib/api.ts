const BASE = (import.meta.env.NEXT_PUBLIC_API_BASE || "http://localhost:8000").replace(/\/+$/, "");

const TOKEN_KEY = "jua_token";

export function getToken(): string | null {
  if (typeof window === "undefined") return null;
  return localStorage.getItem(TOKEN_KEY);
}
export function setToken(token: string | null) {
  if (typeof window === "undefined") return;
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

function headers(extra: Record<string, string> = {}) {
  const h: Record<string, string> = { ...extra };
  const t = getToken();
  if (t) h["Authorization"] = `Bearer ${t}`;
  return h;
}

async function handle(res: Response) {
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.detail || `Request failed (${res.status})`);
  }
  return res.json();
}

export const api = {
  getCompanies: () => fetch(`${BASE}/auth/companies`).then(handle),
  signup: (body: { name: string; email: string; password: string; workspace_id: number; department_id?: number }) =>
    fetch(`${BASE}/auth/signup`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }).then(handle),
  login: (email: string, password: string) =>
    fetch(`${BASE}/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password }),
    }).then(handle),
  demoUsers: () => fetch(`${BASE}/demo/users`).then(handle),
  getPendingUsers: () => fetch(`${BASE}/admin/pending-users`, { headers: headers() }).then(handle),
  approveUser: (id: number) =>
    fetch(`${BASE}/admin/users/${id}/approve`, { method: "POST", headers: headers() }).then(handle),
  rejectUser: (id: number) =>
    fetch(`${BASE}/admin/users/${id}/reject`, { method: "POST", headers: headers() }).then(handle),
  getOwnWorkspaceAnalytics: () =>
    fetch(`${BASE}/admin/workspace/analytics`, { headers: headers() }).then(handle),

  getWorkspaceUsers: () => fetch(`${BASE}/admin/users`, { headers: headers() }).then(handle),
  updateWorkspaceUser: (userId: number, body: { name: string; role: string; status: string; department_id?: number | null }) =>
    fetch(`${BASE}/admin/users/${userId}`, {
      method: "PUT",
      headers: headers({ "Content-Type": "application/json" }),
      body: JSON.stringify(body),
    }).then(handle),

  me: () => fetch(`${BASE}/me`, { headers: headers() }).then(handle),
  history: (threadId?: string) => {
    const url = threadId ? `${BASE}/history?thread_id=${encodeURIComponent(threadId)}` : `${BASE}/history`;
    return fetch(url, { headers: headers() }).then(handle);
  },
  query: (question: string, isPrivate: boolean, threadId?: string, scope?: string) =>
    fetch(`${BASE}/query`, {
      method: "POST",
      headers: headers({ "Content-Type": "application/json" }),
      body: JSON.stringify({ question, is_private: isPrivate, thread_id: threadId, scope }),
    }).then(handle),
  queryStream: (question: string, isPrivate: boolean, threadId?: string, scope?: string) =>
    fetch(`${BASE}/query/stream`, {
      method: "POST",
      headers: headers({ "Content-Type": "application/json" }),
      body: JSON.stringify({ question, is_private: isPrivate, thread_id: threadId, scope }),
    }),
  threads: () => fetch(`${BASE}/threads`, { headers: headers() }).then(handle),
  ingest: (form: FormData) =>
    fetch(`${BASE}/ingest`, { method: "POST", headers: headers(), body: form }).then(handle),
  documents: () => fetch(`${BASE}/documents`, { headers: headers() }).then(handle),
  getDocument: (id: number) => fetch(`${BASE}/documents/${id}`, { headers: headers() }).then(handle),
  createDoc: (body: { source: string; content: string; visibility: string; is_personal: boolean; participants: string; department_id?: number | null }) =>
    fetch(`${BASE}/documents`, {
      method: "POST",
      headers: headers({ "Content-Type": "application/json" }),
      body: JSON.stringify(body),
    }).then(handle),
  updateDocText: (id: number, body: { content: string; visibility: string; is_personal: boolean; participants: string; department_id?: number | null }) =>
    fetch(`${BASE}/documents/${id}`, {
      method: "PUT",
      headers: headers({ "Content-Type": "application/json" }),
      body: JSON.stringify(body),
    }).then(handle),
  updateDoc: (id: number, visibility: string) =>
    fetch(`${BASE}/documents/${id}`, {
      method: "PATCH",
      headers: headers({ "Content-Type": "application/json" }),
      body: JSON.stringify({ visibility }),
    }).then(handle),
  deleteDoc: (id: number) =>
    fetch(`${BASE}/documents/${id}`, { method: "DELETE", headers: headers() }).then(handle),
  usage: () => fetch(`${BASE}/usage`, { headers: headers() }).then(handle),
  topup: (tx_hash: string) =>
    fetch(`${BASE}/topup/verify`, {
      method: "POST",
      headers: headers({ "Content-Type": "application/json" }),
      body: JSON.stringify({ tx_hash }),
    }).then(handle),
  graph: () => fetch(`${BASE}/documents/graph`, { headers: headers() }).then(handle),
  getDepartments: () => fetch(`${BASE}/departments`, { headers: headers() }).then(handle),
  createDepartment: (name: string) =>
    fetch(`${BASE}/departments`, {
      method: "POST",
      headers: headers({ "Content-Type": "application/json" }),
      body: JSON.stringify({ name }),
    }).then(handle),
  getTiers: () => fetch(`${BASE}/admin/tiers`, { headers: headers() }).then(handle),
  superAdmin: {
    getWorkspaces: () => fetch(`${BASE}/super-admin/workspaces`, { headers: headers() }).then(handle),
    createWorkspace: (body: {
      name: string;
      allowed_domains: string;
      credit_balance: number;
      tier: string;
      monthly_query_limit?: number;
      max_users?: number;
      billing_cycle_start?: string;
      billing_cycle_end?: string;
    }) =>
      fetch(`${BASE}/super-admin/workspaces`, {
        method: "POST",
        headers: headers({ "Content-Type": "application/json" }),
        body: JSON.stringify(body),
      }).then(handle),
    toggleWorkspaceActive: (workspaceId: number) =>
      fetch(`${BASE}/super-admin/workspaces/${workspaceId}/toggle-active`, { method: "POST", headers: headers() }).then(handle),
    updateWorkspaceCredits: (workspaceId: number, credits: number) =>
      fetch(`${BASE}/super-admin/workspaces/${workspaceId}/credits`, {
        method: "POST",
        headers: headers({ "Content-Type": "application/json" }),
        body: JSON.stringify({ credits }),
      }).then(handle),
    getWorkspaceAnalytics: (workspaceId: number) =>
      fetch(`${BASE}/super-admin/workspaces/${workspaceId}/analytics`, { headers: headers() }).then(handle),
    updateWorkspace: (workspaceId: number, body: {
      name: string;
      allowed_domains: string;
      tier: string;
      monthly_query_limit: number;
      max_users: number;
      billing_cycle_start: string;
      billing_cycle_end: string;
    }) =>
      fetch(`${BASE}/super-admin/workspaces/${workspaceId}`, {
        method: "PUT",
        headers: headers({ "Content-Type": "application/json" }),
        body: JSON.stringify(body),
      }).then(handle),
    updateTier: (name: string, body: {
      display_name: string;
      monthly_price_usdc: number;
      monthly_query_limit: number;
      max_users: number;
    }) =>
      fetch(`${BASE}/super-admin/tiers/${encodeURIComponent(name)}`, {
        method: "PUT",
        headers: headers({ "Content-Type": "application/json" }),
        body: JSON.stringify(body),
      }).then(handle),
  },
  getApiKeys: () => fetch(`${BASE}/agent/api-keys`, { headers: headers() }).then(handle),
  createApiKey: (name: string, scopes: string) =>
    fetch(`${BASE}/agent/api-keys`, {
      method: "POST",
      headers: headers({ "Content-Type": "application/json" }),
      body: JSON.stringify({ name, scopes }),
    }).then(handle),
  deleteApiKey: (id: number) =>
    fetch(`${BASE}/agent/api-keys/${id}`, { method: "DELETE", headers: headers() }).then(handle),

  getTallyConfig: () => fetch(`${BASE}/api/v1/integrations/tally/config`, { headers: headers() }).then(handle),
  updateTallyConfig: (body: { webhook_secret?: string; department_id?: number | null; default_visibility?: string; is_active?: boolean }) =>
    fetch(`${BASE}/api/v1/integrations/tally/config`, {
      method: "POST",
      headers: headers({ "Content-Type": "application/json" }),
      body: JSON.stringify(body),
    }).then(handle),

  getMetaConfig: () => fetch(`${BASE}/api/v1/integrations/meta/config`, { headers: headers() }).then(handle),
  updateMetaConfig: (body: { ad_account_id?: string; access_token?: string; verify_token?: string; app_secret?: string; department_id?: number | null; default_visibility?: string; is_active?: boolean }) =>
    fetch(`${BASE}/api/v1/integrations/meta/config`, {
      method: "POST",
      headers: headers({ "Content-Type": "application/json" }),
      body: JSON.stringify(body),
    }).then(handle),
  getMetaInsights: () => fetch(`${BASE}/api/v1/integrations/meta/insights`, { headers: headers() }).then(handle),

  getByocStatus: () => fetch(`${BASE}/api/v1/byoc/status`, { headers: headers() }).then(handle),
  generateByocToken: () => fetch(`${BASE}/api/v1/byoc/token`, { method: "POST", headers: headers() }).then(handle),
  updateByocMode: (deployment_mode: string) =>
    fetch(`${BASE}/api/v1/byoc/mode`, {
      method: "POST",
      headers: headers({ "Content-Type": "application/json" }),
      body: JSON.stringify({ deployment_mode }),
    }).then(handle),
};



