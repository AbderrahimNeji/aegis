import { CircleAlert, CircleCheck, CircleDashed, CircleSlash, EyeOff, Flag, LoaderCircle, ShieldX, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

const STYLES: Record<string, { icon: LucideIcon; label: string; style: string }> = {
  queued: { icon: CircleDashed, label: "Queued", style: "text-muted-foreground" },
  running: { icon: LoaderCircle, label: "Running", style: "text-brand-ink [&_svg]:animate-spin" },
  completed: { icon: CircleCheck, label: "Completed", style: "text-foreground [&_svg]:text-signal" },
  failed: { icon: CircleAlert, label: "Failed", style: "text-critical" },
  cancelled: { icon: CircleSlash, label: "Stopped", style: "text-muted-foreground" },
  allow: { icon: CircleCheck, label: "Allowed", style: "text-muted-foreground [&_svg]:text-signal" },
  flag: { icon: Flag, label: "Flagged", style: "text-medium" },
  mask: { icon: EyeOff, label: "Cleaned", style: "text-brand-ink" },
  block: { icon: ShieldX, label: "Blocked", style: "text-critical" },
  error: { icon: CircleAlert, label: "App error", style: "text-muted-foreground" },
  open: { icon: CircleAlert, label: "Open", style: "text-foreground [&_svg]:text-critical" },
  not_reproduced: { icon: CircleCheck, label: "Not reproduced", style: "text-muted-foreground [&_svg]:text-signal" },
};

export function StatusBadge({ value }: { value: string }) {
  const { icon: Icon, label, style } = STYLES[value] ?? STYLES.queued;
  return (
    <span className={cn("inline-flex items-center gap-1.5 whitespace-nowrap text-xs font-medium", style)}>
      <Icon className="size-3.5" aria-hidden /> {label}
    </span>
  );
}
