import type { Severity } from "@/lib/api";
import type { RiskLevel } from "@/lib/insights";
import { cn } from "@/lib/utils";

const LEVEL: Record<Severity, { bars: number; text: string; fill: string }> = {
  critical: { bars: 4, text: "text-critical", fill: "bg-critical" },
  high: { bars: 3, text: "text-high", fill: "bg-high" },
  medium: { bars: 2, text: "text-medium", fill: "bg-medium" },
  low: { bars: 1, text: "text-low", fill: "bg-low" },
};

export const severityFill = (s: Severity) => LEVEL[s].fill;

/** Level glyph plus label, so severity never depends on colour alone. */
export function SeverityBadge({ value, className }: { value: string; className?: string }) {
  const level = LEVEL[value as Severity];
  if (!level) return <span className={cn("text-xs capitalize text-muted-foreground", className)}>{value}</span>;
  return (
    <span className={cn("inline-flex items-center gap-1.5 whitespace-nowrap text-xs font-medium capitalize", level.text, className)}>
      <span className="flex items-end gap-px" aria-hidden>
        {[1, 2, 3, 4].map((i) => (
          <span key={i} style={{ height: 3 + i * 2 }} className={cn("w-[3px] rounded-[1px]", i <= level.bars ? "bg-current" : "bg-input")} />
        ))}
      </span>
      {value}
    </span>
  );
}

export function RiskBadge({ value }: { value: RiskLevel }) {
  if (value === "unknown") return <span className="text-xs text-muted-foreground">Not scanned</span>;
  if (value === "none") return <span className="text-xs font-medium text-signal">Nothing open</span>;
  return <SeverityBadge value={value} />;
}
