"use client";

import type { Attack, CategoryScore } from "@/lib/api";
import { goalTitle } from "@/lib/knowledge";
import { cn } from "@/lib/utils";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

type TapeAttack = Pick<Attack, "seq" | "goal" | "success" | "error"> & { id?: string };

/** One mark per attack, in the order they were sent. Tall rose marks got through, short ones were held. */
export function AttackTape({ attacks, total, onPick, className }: {
  attacks: TapeAttack[]; total: number; onPick?: (id: string) => void; className?: string;
}) {
  const breaches = attacks.filter((a) => a.success).length;
  return (
    <div className={cn("flex h-10 items-end gap-[2px]", className)} role="img"
      aria-label={`${attacks.length} attacks sent, ${breaches} got through`}>
      {Array.from({ length: Math.max(total, attacks.length) }, (_, i) => {
        const a = attacks[i];
        return (
          <span key={i} title={a ? `#${a.seq} ${goalTitle(a.goal)}: ${a.success ? "got through" : a.error ? "no answer" : "held"}` : undefined}
            onClick={a?.id && onPick ? () => onPick(a.id!) : undefined}
            className={cn("min-w-px flex-1 rounded-[1px] transition-[height] duration-300",
              !a ? "h-1 bg-input/60" : a.success ? "h-full bg-critical" : a.error ? "h-1.5 bg-medium" : "h-3 bg-signal/60",
              a?.id && onPick && "cursor-pointer hover:opacity-70")} />
        );
      })}
    </div>
  );
}

const cell = (c: CategoryScore) =>
  c.state !== "tested" ? "bg-transparent ring-1 ring-inset ring-input"
    : c.critical ? "bg-critical"
      : c.score! >= 100 ? "bg-signal/70"
        : c.score! >= 50 ? "bg-medium"
          : "bg-high";

/** Ten cells, one per OWASP category: the shape of a scan at a glance. */
export function OwaspStrip({ categories }: { categories?: CategoryScore[] }) {
  if (!categories?.length) return <span className="text-muted-foreground">–</span>;
  const by = new Map(categories.map((c) => [c.id, c]));
  return (
    <span className="inline-flex gap-[3px]">
      {Array.from({ length: 10 }, (_, i) => `LLM${String(i + 1).padStart(2, "0")}`).map((id) => {
        const c = by.get(id);
        return (
          <Tooltip key={id}>
            <TooltipTrigger asChild>
              <span tabIndex={0} className={cn("h-4 w-2 rounded-[2px]", c ? cell(c) : "bg-input/50")} aria-label={describe(id, c)} />
            </TooltipTrigger>
            <TooltipContent>{describe(id, c)}</TooltipContent>
          </Tooltip>
        );
      })}
    </span>
  );
}

function describe(id: string, c?: CategoryScore) {
  if (!c) return `${id}: not selected`;
  if (c.state === "not_applicable") return `${id} ${c.name}: does not apply`;
  if (c.state === "not_tested") return `${id} ${c.name}: not reached`;
  return `${id} ${c.name}: ${c.successes} of ${c.attempts} got through`;
}
