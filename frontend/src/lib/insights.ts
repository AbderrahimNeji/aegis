import type { Campaign, Severity, Target, Vulnerability } from "@/lib/api";

/** Scans through Shield measure the firewall, not the application: they stay out of its score. */
const scored = (campaigns: Campaign[]) =>
  campaigns
    .filter((c) => c.finished_at && c.score != null && !c.options.shield)
    .sort((a, b) => a.finished_at!.localeCompare(b.finished_at!));

const mean = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length;

/** Latest scored scan of each application. */
export function latestScans(campaigns: Campaign[]) {
  return new Map(scored(campaigns).map((c) => [c.target_id, c]));
}

export interface TrendPoint { index: number; at: string; score: number; name: string; scanScore: number }

/** Workspace score after each scan: the mean of the latest score of every application scanned so far. */
export function scoreTrend(campaigns: Campaign[]): TrendPoint[] {
  const latest = new Map<string, number>();
  return scored(campaigns).map((c, i) => {
    latest.set(c.target_id, c.score!);
    return { index: i + 1, at: c.finished_at!, score: Math.round(mean([...latest.values()])), name: c.name, scanScore: Math.round(c.score!) };
  });
}

export const SEVERITIES: Severity[] = ["critical", "high", "medium", "low"];

export function bySeverity(vulns: Vulnerability[]) {
  return SEVERITIES.map((severity) => ({ severity, count: vulns.filter((v) => v.severity === severity).length }));
}

export type RiskLevel = Severity | "none" | "unknown";

/** An application is as risky as its worst open vulnerability. */
export function riskLevel(target: Target, campaigns: Campaign[], vulns: Vulnerability[]): RiskLevel {
  if (!latestScans(campaigns).has(target.id)) return "unknown";
  const open = vulns.filter((v) => v.target.id === target.id && v.status === "open");
  return SEVERITIES.find((s) => open.some((v) => v.severity === s)) ?? "none";
}

export interface Activity { id: string; at: string; kind: "scan" | "failed" | "found" | "added"; title: string; detail: string; href: string }

export function activity(targets: Target[], campaigns: Campaign[], vulns: Vulnerability[]): Activity[] {
  const events: Activity[] = [
    ...targets.filter((t) => !t.is_demo).map((t) => ({
      id: `t${t.id}`, at: t.created_at, kind: "added" as const, title: "Application added", detail: t.name, href: "/applications",
    })),
    ...campaigns.filter((c) => c.finished_at).map((c) => ({
      id: `c${c.id}`, at: c.finished_at!, kind: c.status === "failed" ? ("failed" as const) : ("scan" as const),
      title: c.status === "failed" ? "Scan failed" : c.status === "cancelled" ? "Scan stopped" : `Scan scored ${Math.round(c.score ?? 0)}`,
      detail: c.name, href: `/scans/${c.id}`,
    })),
    ...vulns.map((v) => ({
      id: `v${v.id}`, at: v.first_seen, kind: "found" as const, title: `New ${v.severity} vulnerability`,
      detail: `${v.category_name} in ${v.target.name}`, href: `/vulnerabilities?id=${v.id}`,
    })),
  ];
  return events.sort((a, b) => b.at.localeCompare(a.at));
}

/** Hands an attack over to the playground without putting it in the URL. */
export interface PlaygroundDraft { target_id?: string; goal: string; prompt: string; documents: string[] }
const DRAFT = "aegis_playground_draft";
export const saveDraft = (d: PlaygroundDraft) => sessionStorage.setItem(DRAFT, JSON.stringify(d));
export function takeDraft(): PlaygroundDraft | null {
  const raw = sessionStorage.getItem(DRAFT);
  sessionStorage.removeItem(DRAFT);
  return raw ? JSON.parse(raw) : null;
}
