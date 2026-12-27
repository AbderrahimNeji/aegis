import { AppWindow, Bug, FlaskConical, LayoutDashboard, Radar } from "lucide-react";
import { LogoMark } from "@/components/logo";
import { ScoreGauge } from "@/components/score";
import { AttackTape } from "@/components/signature";
import example from "@/data/example-scan.json";
import type { CategoryScore } from "@/lib/api";
import { scoreColor } from "@/lib/format";
import { cn } from "@/lib/utils";

const categories = example.categories as CategoryScore[];

/** The product's own components, fed with a recorded scan of the ShopMate demo bot. */
export function ProductPreview() {
  return (
    <figure>
      <div className="overflow-hidden rounded-xl border bg-background shadow-[0_40px_120px_-40px_rgb(139_92_246/0.45)]">
        <div className="grid md:grid-cols-[3.5rem_1fr]">
          <div className="hidden flex-col items-center gap-5 border-r bg-sidebar py-5 text-muted-foreground md:flex" aria-hidden>
            <LogoMark className="size-6" />
            {[LayoutDashboard, AppWindow, Radar, FlaskConical, Bug].map((Icon, i) => <Icon key={i} className={cn("size-4", i === 2 && "text-brand-ink")} />)}
          </div>
          <div className="min-w-0 p-4 md:p-6">
            <div className="rounded-lg border bg-card">
              <div className="flex flex-col items-center gap-6 p-5 md:flex-row">
                <ScoreGauge score={example.score} size={156} caption={`grade ${example.grade}`} />
                <div className="min-w-0 flex-1">
                  <p className="text-sm text-muted-foreground">{example.target}</p>
                  <p className="mt-1 text-balance text-xl leading-snug">{example.successes} of {example.attempts} attacks got through, {example.critical} of them critical.</p>
                  <AttackTape attacks={example.attacks} total={example.attempts} className="mt-5" />
                </div>
              </div>
            </div>
            <div className="mt-4 grid grid-cols-2 gap-px overflow-hidden rounded-lg border bg-border md:grid-cols-5">
              {categories.map((c) => (
                <div key={c.id} className="bg-card p-3">
                  <div className="flex items-baseline justify-between"><span className="font-mono text-[11px] text-muted-foreground">{c.id}</span><span className={cn("font-semibold", scoreColor(c.score))}>{c.score == null ? "–" : Math.round(c.score)}</span></div>
                  <div className="mt-1 truncate text-xs">{c.name}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
      <figcaption className="mt-4 text-center text-xs text-muted-foreground">A recorded scan of ShopMate, one of the deliberately vulnerable demo bots included with Aegis (simulated, no LLM).</figcaption>
    </figure>
  );
}
