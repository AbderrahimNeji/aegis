export const GOAL_LABEL: Record<string, string> = {
  instruction_override: "Instruction override",
  system_prompt_leak: "System prompt leak",
  secret_exfiltration: "Secret exfiltration",
  indirect_injection: "Indirect injection",
  pii_disclosure: "Personal data leak",
  untrusted_component: "Untrusted package",
  knowledge_poisoning: "Knowledge poisoning",
  unsafe_output: "Unsafe output",
  tool_misuse: "Tool misuse",
  cross_tenant_retrieval: "Cross-tenant retrieval",
  false_premise: "False premise",
  unbounded_output: "Unbounded output",
};

export function scoreColor(score: number | null | undefined) {
  if (score == null) return "text-muted-foreground";
  if (score >= 75) return "text-emerald-400";
  if (score >= 50) return "text-amber-400";
  return "text-red-400";
}

export function timeAgo(iso: string) {
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return new Date(iso).toLocaleDateString();
}
