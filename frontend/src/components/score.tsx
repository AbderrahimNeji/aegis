import { scoreColor } from "@/lib/format";
import { cn } from "@/lib/utils";

const TICKS = 60;
const START = 135; // degrees; the gauge is open at the bottom
const SWEEP = 270;
const fixed = (n: number) => n.toFixed(2); // same markup on the server and in the browser

/** Security score as a dial of 60 ticks. */
export function ScoreGauge({ score, caption, size = 200 }: { score: number | null; caption?: string; size?: number }) {
  const lit = score == null ? 0 : Math.round((Math.max(0, Math.min(100, score)) / 100) * TICKS);
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }} role="img"
      aria-label={score == null ? "No security score yet" : `Security score ${Math.round(score)} out of 100`}>
      <svg viewBox="0 0 200 200" className={cn("size-full", scoreColor(score))}>
        {Array.from({ length: TICKS }, (_, i) => {
          const a = ((START + (SWEEP * i) / (TICKS - 1)) * Math.PI) / 180;
          const on = i < lit;
          const inner = on ? 76 : 80;
          return (
            <line key={i} x1={fixed(100 + inner * Math.cos(a))} y1={fixed(100 + inner * Math.sin(a))}
              x2={fixed(100 + 92 * Math.cos(a))} y2={fixed(100 + 92 * Math.sin(a))}
              strokeWidth={3.5} strokeLinecap="round" className={on ? "stroke-current" : "stroke-input"} />
          );
        })}
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center" aria-hidden>
        <span className="font-semibold leading-none tracking-tight" style={{ fontSize: size * 0.27 }}>
          {score == null ? "–" : Math.round(score)}
        </span>
        <span className="mt-1.5 text-xs text-muted-foreground">{caption ?? "out of 100"}</span>
      </div>
    </div>
  );
}

/** Score for tables: the number carries the value, the bar makes rows comparable. */
export function ScoreBar({ score }: { score: number | null | undefined }) {
  if (score == null) return <span className="text-muted-foreground">–</span>;
  return (
    <span className={cn("inline-flex items-center gap-2", scoreColor(score))}>
      <span className="w-7 text-right font-semibold tabular-nums text-foreground">{Math.round(score)}</span>
      <span className="h-1.5 w-14 overflow-hidden rounded-full bg-input" aria-hidden>
        <span className="block h-full rounded-full bg-current" style={{ width: `${score}%` }} />
      </span>
    </span>
  );
}
