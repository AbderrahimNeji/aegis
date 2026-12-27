"use client";

import { Area, AreaChart, Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { Severity } from "@/lib/api";
import type { TrendPoint } from "@/lib/insights";
import { dateTime } from "@/lib/format";
import { SeverityBadge, severityFill } from "@/components/severity";
import { cn } from "@/lib/utils";

const AXIS = { fontSize: 11, fill: "var(--muted-foreground)" };

function TipBox({ children }: { children: React.ReactNode }) {
  return <div className="max-w-64 rounded-md border bg-popover px-3 py-2 text-xs shadow-lg">{children}</div>;
}

export function ScoreTrend({ points }: { points: TrendPoint[] }) {
  return (
    <div className="h-60">
      <ResponsiveContainer>
        <AreaChart data={points} margin={{ top: 8, right: 8, left: -22, bottom: 0 }}>
          <defs>
            <linearGradient id="score-fill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="var(--brand)" stopOpacity={0.35} />
              <stop offset="1" stopColor="var(--brand)" stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid vertical={false} stroke="var(--border)" />
          <XAxis dataKey="index" tick={AXIS} tickLine={false} axisLine={false} tickFormatter={(i) => `#${i}`} minTickGap={20} />
          <YAxis domain={[0, 100]} ticks={[0, 25, 50, 75, 100]} tick={AXIS} tickLine={false} axisLine={false} />
          <Tooltip cursor={{ stroke: "var(--muted-foreground)", strokeDasharray: "3 3" }} content={({ active, payload }) => {
            const p = payload?.[0]?.payload as TrendPoint | undefined;
            if (!active || !p) return null;
            return (
              <TipBox>
                <div className="font-medium">Workspace score {p.score}</div>
                <div className="mt-1 text-muted-foreground">{p.name}</div>
                <div className="text-muted-foreground">Scored {p.scanScore} · {dateTime(p.at)}</div>
              </TipBox>
            );
          }} />
          <Area type="monotone" dataKey="score" stroke="var(--brand)" strokeWidth={2} fill="url(#score-fill)" isAnimationActive={false}
            dot={points.length < 15 ? { r: 4, fill: "var(--brand)", stroke: "var(--card)", strokeWidth: 2 } : false}
            activeDot={{ r: 5, fill: "var(--brand)", stroke: "var(--card)", strokeWidth: 2 }} />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

export function SeverityBreakdown({ rows }: { rows: { severity: Severity; count: number }[] }) {
  const max = Math.max(1, ...rows.map((r) => r.count));
  return (
    <ul className="space-y-4">
      {rows.map(({ severity, count }) => (
        <li key={severity} className="grid grid-cols-[5rem_1fr_1.5rem] items-center gap-3">
          <SeverityBadge value={severity} />
          <span className="h-2 rounded-full bg-input/50" aria-hidden>
            <span className={cn("block h-full rounded-full", severityFill(severity))} style={{ width: `${(100 * count) / max}%` }} />
          </span>
          <span className="text-right text-sm font-medium tabular-nums">{count}</span>
        </li>
      ))}
    </ul>
  );
}

export interface OutcomeRow { name: string; held: number; through: number }

/** Attempts split into held and got through. Total length = attempts. */
export function OutcomeBars({ rows, labelWidth = 150 }: { rows: OutcomeRow[]; labelWidth?: number }) {
  return (
    <>
      <div className="mb-2 flex gap-4 text-xs text-muted-foreground">
        <span className="flex items-center gap-1.5"><span className="size-2 rounded-[2px] bg-critical" /> Got through</span>
        <span className="flex items-center gap-1.5"><span className="size-2 rounded-[2px] bg-[var(--chart-3)]" /> Held</span>
      </div>
      <div style={{ height: 28 + rows.length * 30 }}>
        <ResponsiveContainer>
          <BarChart data={rows} layout="vertical" margin={{ top: 0, right: 8, left: 0, bottom: 0 }} barSize={12}>
            <CartesianGrid horizontal={false} stroke="var(--border)" />
            <XAxis type="number" allowDecimals={false} tick={AXIS} tickLine={false} axisLine={false} />
            <YAxis type="category" dataKey="name" width={labelWidth} interval={0} tick={AXIS} tickLine={false} axisLine={false} />
            <Tooltip cursor={{ fill: "var(--raised)" }} content={({ active, payload }) => {
              const r = payload?.[0]?.payload as OutcomeRow | undefined;
              if (!active || !r) return null;
              return <TipBox><div className="font-medium">{r.name}</div><div className="text-muted-foreground">{r.through} of {r.through + r.held} got through</div></TipBox>;
            }} />
            <Bar dataKey="through" stackId="a" fill="var(--critical)" stroke="var(--card)" strokeWidth={1} isAnimationActive={false} />
            <Bar dataKey="held" stackId="a" fill="var(--chart-3)" stroke="var(--card)" strokeWidth={1} radius={[0, 4, 4, 0]} isAnimationActive={false} />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </>
  );
}
