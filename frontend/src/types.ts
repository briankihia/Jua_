export type Role = "member" | "management" | "admin" | "super_admin";

export type Me = {
  id: number;
  name: string;
  role: Role;
  email: string;
  workspace_id?: number;
  department_id?: number | null;
};

export type WorkspaceInfo = {
  id: number;
  name: string;
  tier: string;
  monthly_query_limit: number;
  monthly_queries_used: number;
  max_users: number;
  current_users_count: number;
  billing_cycle_start: string | null;
  billing_cycle_end: string | null;
};

export type Source = {
  n: number;
  source: string;
  loc?: string;
  snippet: string;
  similarity?: number;
};

export type Msg = {
  role: "user" | "assistant";
  content: string;
  sources?: Source[];
};

export type Thread = { id: string; title: string; created_at: string };

export type Doc = {
  id: number;
  source: string;
  visibility: string;
  is_personal: boolean;
  uploader_id: number;
  uploader: string;
  mine: boolean;
  chunks: number;
  department_id?: number | null;
  created_at?: string;
  status?: string;
};

export type Department = { id: number; name: string };

export type AgentApiKey = {
  id: number;
  name: string;
  scopes: string;
  created_at: string;
  raw_key?: string;
};

export type Tier = {
  name: string;
  display_name: string;
  monthly_price_usdc: number;
  monthly_query_limit: number;
  max_users: number;
};

/** Relative under 24h, absolute beyond it (§12). */
export function when(iso: string | null | undefined): string {
  if (!iso) return "—";
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return "—";
  const secs = Math.floor((Date.now() - then) / 1000);
  if (secs < 60) return "just now";
  if (secs < 3600) return `${Math.floor(secs / 60)} minutes ago`;
  if (secs < 86400) return `${Math.floor(secs / 3600)} hours ago`;
  return new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}

export function countOf(n: number, one: string, many = `${one}s`): string {
  return `${n.toLocaleString()} ${n === 1 ? one : many}`;
}

export type GraphNode = {
  id: number;
  label: string;
  visibility: string;
  department_id?: number | null;
  department_name?: string | null;
};

export type GraphLink = {
  source: number;
  target: number;
  relation_type?: string;
  weight?: number;
  provenance?: string;
};

export type WorkspaceUser = {
  id: number;
  name: string;
  email: string;
  role: Role;
  status: string;
  department_id?: number | null;
  department_name?: string | null;
  created_at?: string;
};

export type AdminWorkspace = {
  id: number;
  name: string;
  allowed_domains: string;
  is_active: boolean;
  tier: string;
  credit_balance: number;
  monthly_query_limit: number;
  max_users: number;
  billing_cycle_start: string | null;
  billing_cycle_end: string | null;
  user_count: number;
  doc_count: number;
};
