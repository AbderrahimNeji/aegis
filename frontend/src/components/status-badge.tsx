import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

const STYLES: Record<string, string> = {
  queued: "bg-zinc-500/15 text-zinc-300",
  running: "bg-sky-500/15 text-sky-300 animate-pulse",
  completed: "bg-emerald-500/15 text-emerald-300",
  failed: "bg-red-500/15 text-red-300",
  cancelled: "bg-amber-500/15 text-amber-300",
  critical: "bg-red-500/20 text-red-300",
  high: "bg-orange-500/20 text-orange-300",
  medium: "bg-amber-500/20 text-amber-300",
  info: "bg-zinc-500/15 text-zinc-300",
};

export function StatusBadge({ value }: { value: string }) {
  return <Badge className={cn("border-0 font-medium capitalize", STYLES[value] ?? STYLES.info)}>{value}</Badge>;
}
