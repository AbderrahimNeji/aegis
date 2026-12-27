"use client";

import Link from "next/link";
import { AppWindow, Bug, CircleAlert, Plus, Radar } from "lucide-react";
import { ScoreTrend, SeverityBreakdown } from "@/components/charts";
import { PageHeader, Panel } from "@/components/page-header";
import { ScanTable } from "@/components/scan-table";
import { ScoreGauge } from "@/components/score";
import { useSession } from "@/components/session";
import { SeverityBadge } from "@/components/severity";
import { EmptyState, ErrorState, PageSkeleton } from "@/components/states";
import { Button } from "@/components/ui/button";
import type { Campaign, Target, Vulnerability } from "@/lib/api";
import { plural, timeAgo } from "@/lib/format";
import { activity, bySeverity, latestScans, scoreTrend } from "@/lib/insights";
import { goalTitle } from "@/lib/knowledge";
import { useApi } from "@/lib/use-api";
import { cn } from "@/lib/utils";

export default function Overview() {
  const { membership, canEdit } = useSession();
  const targets = useApi<Target[]>("/api/targets");
  const scans = useApi<Campaign[]>("/api/campaigns");
  const vulns = useApi<Vulnerability[]>("/api/vulnerabilities");
  const error = targets.error ?? scans.error ?? vulns.error;
  const retry = () => { targets.reload(); scans.reload(); vulns.reload(); };

  const newScan = canEdit && <Button asChild><Link href="/scans/new"><Plus /> New scan</Link></Button>;
  const header = <PageHeader title="Security overview" description={`How the LLM applications of ${membership.org_name} hold up against attacks.`} />;
  if (error) return <>{header}<ErrorState message={error} retry={retry} /></>;
  if (!targets.data || !scans.data || !vulns.data) return <>{header}<PageSkeleton /></>;

  if (scans.data.length === 0) {
    return (
      <>
        {header}
        <Panel>
          <EmptyState icon={Radar} title="Run your first scan"
            text="Your workspace comes with three deliberately vulnerable demo bots. Scan one to see what a report looks like; it takes a few seconds.">
            {newScan}
            <Button variant="outline" asChild><Link href="/playground">Try a single attack</Link></Button>
          </EmptyState>
        </Panel>
      </>
    );
  }

  const trend = scoreTrend(scans.data);
  const score = trend.at(-1)?.score ?? null;
  const change = trend.length > 1 ? trend.at(-1)!.score - trend.at(-2)!.score : null;
  const tested = latestScans(scans.data);
  const open = vulns.data.filter((v) => v.status === "open");
  const serious = open.filter((v) => v.severity === "critical" || v.severity === "high");
  const critical = serious.filter((v) => v.severity === "critical").length;
  const events = activity(targets.data, scans.data, vulns.data).slice(0, 7);
  const latest = [...open].sort((a, b) => b.last_seen.localeCompare(a.last_seen)).slice(0, 5);

  return (
    <>
      {header}
      <div className="grid gap-4 xl:grid-cols-3">
        <Panel className="xl:row-span-2">
          <div className="flex flex-col items-center gap-3 text-center">
            <ScoreGauge score={score} size={232} caption="security score" />
            <p className="max-w-64 text-sm text-muted-foreground">
              Average of the latest scan of {plural(tested.size, "application")}.
              {change != null && change !== 0 && <span className="text-foreground"> {change > 0 ? `Up ${change}` : `Down ${-change}`} since the scan before.</span>}
            </p>
          </div>
        </Panel>

        <div className="grid grid-cols-2 gap-4 xl:col-span-2 xl:grid-cols-4">
          <Tile icon={AppWindow} label="Applications tested" value={tested.size} detail={`of ${targets.data.length} registered`} href="/applications" />
          <Tile icon={Radar} label="Security scans" value={scans.data.length} detail={`${scans.data.reduce((s, c) => s + (c.summary.attempts ?? 0), 0)} attacks sent`} href="/scans" />
          <Tile icon={Bug} label="Open vulnerabilities" value={open.length} detail={`${vulns.data.length - open.length} not reproduced`} href="/vulnerabilities" />
          <Tile icon={CircleAlert} label="Critical and high" value={serious.length} detail={`${critical} critical, ${serious.length - critical} high`} href="/vulnerabilities" alert={serious.length > 0} />
        </div>

        <Panel title="Open vulnerabilities by severity" className="xl:col-span-2">
          <SeverityBreakdown rows={bySeverity(open)} />
        </Panel>

        <Panel title="Score after each scan" description="Average of the latest score of every application" className="xl:col-span-2">
          {trend.length ? <ScoreTrend points={trend} /> : <p className="py-16 text-center text-sm text-muted-foreground">No scan has finished yet.</p>}
        </Panel>

        <Panel title="Latest findings" action={<TextLink href="/vulnerabilities">View all</TextLink>} flush>
          {latest.length === 0 && <p className="px-5 pb-5 pt-2 text-sm text-muted-foreground">Nothing open. Scan another application or a new version.</p>}
          <ul className="pb-2">
            {latest.map((v) => (
              <li key={v.id}>
                <Link href={`/vulnerabilities?id=${v.id}`} className="block px-5 py-2.5 outline-none hover:bg-raised focus-visible:bg-raised">
                  <span className="flex items-center justify-between gap-3">
                    <span className="truncate text-sm font-medium">{goalTitle(v.goal)}</span><SeverityBadge value={v.severity} />
                  </span>
                  <span className="mt-0.5 block truncate text-xs text-muted-foreground">{v.target.name}, {timeAgo(v.last_seen)}</span>
                </Link>
              </li>
            ))}
          </ul>
        </Panel>

        <Panel title="Recent scans" className="xl:col-span-2" action={<TextLink href="/scans">View all</TextLink>} flush>
          <ScanTable scans={scans.data.slice(0, 7)} compact />
        </Panel>

        <Panel title="Activity">
          <ol className="relative space-y-4 before:absolute before:bottom-2 before:left-[3px] before:top-2 before:w-px before:bg-border">
            {events.map((e) => (
              <li key={e.id} className="relative pl-5">
                <span className={cn("absolute left-0 top-1.5 size-[7px] rounded-full ring-4 ring-card",
                  e.kind === "found" ? "bg-critical" : e.kind === "failed" ? "bg-medium" : e.kind === "added" ? "bg-brand" : "bg-signal")} aria-hidden />
                <Link href={e.href} className="block text-sm hover:text-brand-ink">{e.title}</Link>
                <span className="block truncate text-xs text-muted-foreground">{e.detail}, {timeAgo(e.at)}</span>
              </li>
            ))}
          </ol>
        </Panel>
      </div>
    </>
  );
}

function TextLink({ href, children }: { href: string; children: React.ReactNode }) {
  return <Link href={href} className="text-xs text-brand-ink hover:underline">{children}</Link>;
}

function Tile({ icon: Icon, label, value, detail, href, alert }: {
  icon: typeof Bug; label: string; value: number; detail: string; href: string; alert?: boolean;
}) {
  return (
    <Link href={href} className="rounded-lg border bg-card p-4 outline-none transition-colors hover:border-input focus-visible:ring-3 focus-visible:ring-ring/50">
      <span className="flex items-center justify-between gap-2 text-xs text-muted-foreground">{label}<Icon className={cn("size-4 shrink-0", alert && "text-critical")} /></span>
      <span className="mt-3 block text-3xl font-semibold tracking-tight">{value}</span>
      <span className="mt-1 block text-xs text-muted-foreground">{detail}</span>
    </Link>
  );
}
