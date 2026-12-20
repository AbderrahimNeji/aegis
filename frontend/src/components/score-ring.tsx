import { scoreColor } from "@/lib/format";
import { cn } from "@/lib/utils";

export function ScoreRing({ score, grade, size = 132 }: { score: number | null; grade?: string; size?: number }) {
  const r = 52;
  const c = 2 * Math.PI * r;
  const pct = score == null ? 0 : Math.max(0, Math.min(100, score)) / 100;
  return (
    <div className="relative" style={{ width: size, height: size }}>
      <svg viewBox="0 0 120 120" className="size-full -rotate-90">
        <circle cx="60" cy="60" r={r} className="fill-none stroke-muted" strokeWidth="10" />
        <circle
          cx="60" cy="60" r={r} strokeWidth="10" strokeLinecap="round"
          className={cn("fill-none stroke-current transition-all duration-700", scoreColor(score))}
          strokeDasharray={c} strokeDashoffset={c * (1 - pct)}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className={cn("text-3xl font-bold tabular-nums", scoreColor(score))}>{score == null ? "–" : Math.round(score)}</span>
        <span className="text-xs text-muted-foreground">{grade ? `grade ${grade}` : "/ 100"}</span>
      </div>
    </div>
  );
}
