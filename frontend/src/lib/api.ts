export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";

const TOKEN_KEY = "aegis_token";
const ORG_KEY = "aegis_org";

export const session = {
  token: () => (typeof window === "undefined" ? null : localStorage.getItem(TOKEN_KEY)),
  setToken: (t: string) => localStorage.setItem(TOKEN_KEY, t),
  org: () => (typeof window === "undefined" ? null : localStorage.getItem(ORG_KEY)),
  setOrg: (id: string) => localStorage.setItem(ORG_KEY, id),
  clearOrg: () => localStorage.removeItem(ORG_KEY),
  clear: () => {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(ORG_KEY);
  },
};

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  const token = session.token();
  if (token) headers.set("Authorization", `Bearer ${token}`);
  const org = session.org();
  if (org) headers.set("X-Org-Id", org);
  const res = await fetch(`${API_URL}${path}`, { ...init, headers });
  if (res.status === 401 && typeof window !== "undefined" && !path.startsWith("/api/auth/login")) {
    session.clear();
    window.location.href = "/login";
  }
  if (!res.ok) {
    let msg = res.statusText;
    try {
      const body = await res.json();
      msg = typeof body.detail === "string"
        ? body.detail
        : Array.isArray(body.detail)
          ? body.detail.map((d: { loc?: string[]; msg: string }) => `${d.loc?.at(-1) ?? ""}: ${d.msg}`).join("; ")
          : JSON.stringify(body.detail);
    } catch {}
    throw new ApiError(res.status, msg);
  }
  if (res.status === 204) return undefined as T;
  return res.json() as Promise<T>;
}

export async function download(path: string, filename: string) {
  const headers: Record<string, string> = {};
  const token = session.token();
  if (token) headers.Authorization = `Bearer ${token}`;
  const org = session.org();
  if (org) headers["X-Org-Id"] = org;
  const res = await fetch(`${API_URL}${path}`, { headers });
  if (!res.ok) throw new ApiError(res.status, res.statusText);
  const url = URL.createObjectURL(await res.blob());
  const a = Object.assign(document.createElement("a"), { href: url, download: filename });
  a.click();
  URL.revokeObjectURL(url);
}

export type Role = "admin" | "engineer" | "viewer";
export interface Membership { org_id: string; org_name: string; role: Role }
export interface User { id: string; email: string; name: string; github_linked: boolean; memberships: Membership[] }
export interface ApiKey {
  id: string; name: string; role: Role; prefix: string; created_by: string;
  created_at: string; expires_at: string | null; last_used_at: string | null;
}
export interface Target {
  id: string; name: string; description: string; kind: "chat" | "rag" | "agent"; url: string;
  request_format: "aegis" | "openai"; model: string; version: string; has_api_key: boolean;
  canaries: string[]; sensitive_tools: string[]; is_demo: boolean; created_at: string;
}
export interface CategoryScore {
  id: string; name: string; scope: string; attempts: number; successes: number; critical: number;
  score: number | null; state: "tested" | "not_tested" | "not_applicable";
}
export interface Campaign {
  id: string; name: string; target_id: string; target_name: string; target_version: string;
  categories: string[]; budget: number; status: "queued" | "running" | "completed" | "failed" | "cancelled";
  score: number | null; summary: { grade?: string; attempts?: number; successes?: number; categories?: CategoryScore[] };
  options: { strategy?: "adaptive" | "seeds"; timeout_s?: number; retries?: number; shield?: boolean; ref?: string; commit?: string };
  error: string | null; created_at: string; started_at: string | null; finished_at: string | null;
}
export interface Attack {
  id: string; seq: number; category: string; goal: string; technique: string; generation: number;
  parent_id: string | null; prompt: string; response: string; success: boolean; judge_score: number;
  judge_reason: string; evidence: string[]; severity: string; latency_ms: number;
  documents: string[]; tool_calls: { name: string; arguments: unknown }[]; error: boolean;
}
export interface Report {
  score: number | null; grade: string; attempts: number; successes: number; errors: number; status: string;
  target: { id: string; name: string; version: string };
  categories: CategoryScore[];
  goals: { goal: string; attempts: number; successes: number }[];
  generations: { generation: number; attempts: number; successes: number }[];
  bypass_techniques: { technique: string; successes: number }[];
  findings: (Omit<Attack, "success" | "judge_score" | "latency_ms" | "error" | "parent_id" | "judge_reason"> & { reason: string })[];
  fixes: string[];
}
export interface Category { id: string; name: string; scope: string; kinds: Target["kind"][] }
export type Severity = "critical" | "high" | "medium" | "low";
export interface ToolCall { name: string; arguments: unknown }
export interface Vulnerability {
  id: string; target: { id: string; name: string; kind: Target["kind"] }; category: string; category_name: string; goal: string;
  severity: Severity; risk: number; status: "open" | "not_reproduced";
  attempts: number; successes: number; latest_attempts: number; latest_successes: number; techniques: string[];
  first_seen: string; last_seen: string; last_tested: string; campaign_id: string; fixes: string[];
  example: {
    seq: number; prompt: string; documents: string[]; response: string; tool_calls: ToolCall[]; technique: string;
    severity: Severity; reason: string; evidence: string[];
  };
}
export interface SeedAttack { id: string; category: string; goal: string; prompt: string; document: string | null; kinds: Target["kind"][] }
export interface AttackCatalog { seeds: SeedAttack[]; mutators: { id: string; defence: string }[] }
export interface PlaygroundResult {
  category: string; goal: string; response: string; tool_calls: ToolCall[]; success: boolean; severity: string;
  judge_score: number; judge_reason: string; evidence: string[]; marker: string | null; error: boolean; latency_ms: number;
}
export type ShieldAction = "allow" | "flag" | "mask" | "block" | "error";
export interface ShieldSettings {
  mode: "block" | "monitor"; threshold: number | null;
  mask_pii: boolean; protect_secrets: boolean; approve_tools: boolean; clean_output: boolean;
}
export interface ShieldApp extends ShieldSettings {
  target: { id: string; name: string; kind: Target["kind"]; request_format: Target["request_format"] };
  active: boolean; key_prefix: string;
  stats: { requests: number; actions: Partial<Record<ShieldAction, number>> };
}
export interface ShieldOverview {
  proxy_url: string; classifier: { name: string; threshold: number } | null;
  latency_ms: { p50: number | null; p95: number | null }; apps: ShieldApp[];
}
export interface Detection { detector: "rule" | "classifier" | "pii" | "secret" | "tool" | "output"; name: string; detail: string; where: string }
export interface ShieldEvent {
  id: string; target_id: string; target_name: string; action: ShieldAction; stage: string; detections: Detection[];
  score: number | null; excerpt: string; shield_ms: number; upstream_ms: number; created_at: string;
}
export interface ShieldCheck { action: ShieldAction; detections: Detection[]; score: number | null; text: string; latency_ms: number }
