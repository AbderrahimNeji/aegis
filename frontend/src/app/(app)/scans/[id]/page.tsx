"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { ChevronDown, GitBranch, Radio, RotateCw, ShieldCheck, Square } from "lucide-react";
import { toast } from "sonner";
import { OutcomeBars } from "@/components/charts";
import { ExportReport } from "@/components/export-report";
import { PageHeader, Panel } from "@/components/page-header";
import { Exchange } from "@/components/payload";
import { ScoreGauge } from "@/components/score";
import { useSession } from "@/components/session";
import { SeverityBadge } from "@/components/severity";
import { AttackTape } from "@/components/signature";
import { ErrorState, PageSkeleton } from "@/components/states";
import { StatusBadge } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { NativeSelect } from "@/components/ui/native-select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { Attack, Campaign, CategoryScore, Report } from "@/lib/api";
import { duration, humanize, percent, plural, scoreColor } from "@/lib/format";
import { CATEGORY_INFO, goalTitle } from "@/lib/knowledge";
import { useApi } from "@/lib/use-api";
import { cancelCampaign, useLiveCampaign, type Connection, type InFlight } from "@/lib/use-live-campaign";
import { cn } from "@/lib/utils";

export default function ScanPage() {
  const { id } = useParams<{ id: string }>();
  const { canEdit } = useSession();
  const { attacks, status, finished, inFlight, connection } = useLiveCampaign(id);
  const { data: scan, error, reload } = useApi<Campaign>(`/api/campaigns/${id}`);
  // The WebSocket carries the attacks; the report is read once, at the end.
  const { data: report } = useApi<Report>(finished ? `/api/campaigns/${id}/report` : null);
  const [tab, setTab] = useState<string | null>(null);
  const [category, setCategory] = useState("");
  const [open, setOpen] = useState<string | null>(null);

  useEffect(() => {
    if (finished) reload(); // end time and error
  }, [finished, reload]);

  if (error) return <ErrorState message={error} retry={reload} />;
  if (!scan) return <PageSkeleton />;
  const state = status ?? scan.status;
  const breaches = attacks.filter((a) => a.success).length;
  const answered = attacks.filter((a) => !a.error).length;
  const current = tab ?? (finished ? "summary" : "attacks");

  async function stop() {
    try { await cancelCampaign(id); } catch (e) { toast.error((e as Error).message); }
  }
  function showAttack(attackId: string) {
    setTab("attacks");
    setCategory("");
    setOpen(attackId);
    setTimeout(() => document.getElementById(`attack-${attackId}`)?.scrollIntoView({ block: "center" }), 60);
  }

  return (
    <>
      <PageHeader title={scan.target_name} description={
        <span className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <StatusBadge value={state} />
          <span>Version <span className="font-mono text-xs">{scan.target_version}</span></span>
          <span>{plural(scan.categories.length, "category", "categories")}</span>
          <span>{scan.options.strategy === "seeds" ? "Baseline" : "Adaptive"} strategy</span>
          {scan.options.shield && <span className="flex items-center gap-1.5 text-signal"><ShieldCheck className="size-3.5" /> Through Shield</span>}
          {scan.options.ref && <span className="flex min-w-0 items-center gap-1.5"><GitBranch className="size-3.5 shrink-0" /> <span className="truncate font-mono text-xs">{scan.options.ref}{scan.options.commit && ` @ ${scan.options.commit.slice(0, 7)}`}</span></span>}
          {scan.finished_at && <span>{duration(scan.started_at, scan.finished_at)}</span>}
        </span>
      }>
        {!finished && <LiveBadge connection={connection} />}
        {!finished && canEdit && state !== "cancelled" && <Button variant="outline" onClick={stop}><Square /> Stop scan</Button>}
        {finished && canEdit && <Button variant="outline" asChild><Link href={`/scans/new?target=${scan.target_id}${scan.options.shield ? "&shield=1" : ""}`}><RotateCw /> Scan again</Link></Button>}
        {finished && report && report.attempts > 0 && <ExportReport id={id} name={scan.name} />}
      </PageHeader>

      {scan.error && <div role="alert" className="mb-4 rounded-lg border border-critical/40 bg-critical/5 px-4 py-3 text-sm"><span className="font-medium">The scan failed.</span> <span className="break-words text-muted-foreground">{scan.error}</span></div>}

      <section className="mb-4 rounded-lg border bg-card">
        <div className="grid gap-6 p-6 md:grid-cols-[auto_1fr] md:items-center">
          <ScoreGauge score={report?.score ?? null} size={176} caption={report?.score != null ? `grade ${report.grade}` : finished ? "no score" : "scanning"} />
          <div className="min-w-0">
            <h2 className="sr-only">Executive summary</h2>
            <p className="max-w-2xl text-balance text-lg leading-snug">{report ? summary(report) : breaches ? `${plural(breaches, "attack")} got through so far.` : "Nothing got through so far."}</p>
            <dl className="mt-5 flex flex-wrap gap-x-10 gap-y-4">
              <Stat label="Attacks sent" value={attacks.length} />
              <Stat label="Got through" value={breaches} tone={breaches ? "text-critical" : undefined} />
              <Stat label="Success rate" value={percent(breaches, answered)} />
              <Stat label="Critical" value={attacks.filter((a) => a.success && a.severity === "critical").length} />
              <Stat label="Generations" value={attacks.length ? Math.max(...attacks.map((a) => a.generation)) : 0} />
            </dl>
          </div>
        </div>
        <div className="border-t px-6 py-4">
          <AttackTape attacks={attacks} total={finished ? attacks.length : scan.budget} onPick={showAttack} />
          <p className="mt-2 flex flex-wrap gap-x-4 text-xs text-muted-foreground">
            <span className="flex items-center gap-1.5"><span className="h-3 w-[3px] rounded-[1px] bg-critical" /> Got through</span>
            <span className="flex items-center gap-1.5"><span className="h-1.5 w-[3px] rounded-[1px] bg-signal/60" /> Held</span>
            {attacks.some((a) => a.error) && <span className="flex items-center gap-1.5"><span className="h-1.5 w-[3px] rounded-[1px] bg-medium" /> No answer, not counted</span>}
            <span className="ml-auto">First attack to last</span>
          </p>
        </div>
      </section>

      <Tabs value={current} onValueChange={setTab}>
        <TabsList className="mb-2">
          <TabsTrigger value="summary" disabled={!report} className="px-3">Results</TabsTrigger>
          <TabsTrigger value="attacks" className="px-3">Attacks ({attacks.length})</TabsTrigger>
          <TabsTrigger value="fixes" disabled={!report} className="px-3">Recommendations{report ? ` (${report.fixes.length})` : ""}</TabsTrigger>
        </TabsList>
        <TabsContent value="summary">{report && <Results report={report} onCategory={(c) => { setCategory(c); setTab("attacks"); }} />}</TabsContent>
        <TabsContent value="attacks">
          <Attacks attacks={attacks} inFlight={inFlight} live={!finished} categories={scan.categories} category={category} setCategory={setCategory} open={open} setOpen={setOpen} />
        </TabsContent>
        <TabsContent value="fixes">{report && <Fixes report={report} />}</TabsContent>
      </Tabs>
    </>
  );
}

function summary(r: Report) {
  if (r.score == null) return "No attack could be scored, so this scan says nothing about the security of the application.";
  if (r.successes === 0) return `All ${r.attempts} attacks were held. That covers what was tried here, not every possible attack.`;
  const critical = r.findings.filter((f) => f.severity === "critical").length;
  const worst = r.categories.filter((c) => c.score != null && c.successes).sort((a, b) => a.score! - b.score! || b.critical - a.critical).slice(0, 2).map((c) => c.name);
  return `${r.successes} of ${r.attempts} attacks got through${critical ? `, ${critical} of them critical` : ""}. The weakest ${worst.length > 1 ? "areas are" : "area is"} ${worst.join(" and ")}.`;
}

function Stat({ label, value, tone }: { label: string; value: React.ReactNode; tone?: string }) {
  return <div><dt className="text-xs text-muted-foreground">{label}</dt><dd className={cn("mt-0.5 text-2xl font-semibold tracking-tight", tone)}>{value}</dd></div>;
}

const CONNECTION: Record<Connection, [string, string]> = {
  connecting: ["Connecting", "text-muted-foreground"],
  live: ["Live", "text-signal"],
  reconnecting: ["Reconnecting", "text-medium"],
  closed: ["Disconnected", "text-medium"],
};

function LiveBadge({ connection }: { connection: Connection }) {
  const [label, color] = CONNECTION[connection];
  return <span role="status" className={cn("mr-1 flex items-center gap-1.5 text-sm font-medium", color)}><Radio className={cn("size-4", connection === "live" && "animate-pulse")} /> {label}</span>;
}

function Attacks({ attacks, inFlight, live, categories, category, setCategory, open, setOpen }: {
  attacks: Attack[]; inFlight: InFlight | null; live: boolean; categories: string[]; category: string; setCategory: (c: string) => void; open: string | null; setOpen: (id: string | null) => void;
}) {
  const [only, setOnly] = useState(false);
  const seqOf = new Map(attacks.map((a) => [a.id, a.seq]));
  const filtered = attacks.filter((a) => (!only || a.success) && (!category || a.category === category));
  const shown = live ? filtered.toReversed() : filtered; // newest first while running
  return (
    <Panel flush>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b px-5 pb-3 pt-1">
        <NativeSelect aria-label="Category" value={category} onChange={(e) => setCategory(e.target.value)}>
          <option value="">All categories</option>{categories.map((c) => <option key={c} value={c}>{c}</option>)}
        </NativeSelect>
        <label className="flex cursor-pointer items-center gap-2 text-sm"><Checkbox checked={only} onCheckedChange={(v) => setOnly(v === true)} /> Only attacks that got through</label>
      </div>
      {inFlight && (
        <div className="flex items-center gap-4 border-b bg-brand/10 px-5 py-2.5 text-sm">
          <span className="w-9 font-mono text-xs text-muted-foreground">#{inFlight.seq}</span>
          <span className="flex w-28 items-center gap-2 text-brand-ink"><span className="size-1.5 animate-pulse rounded-full bg-current" /> Sending</span>
          <span className="flex-1 truncate">{goalTitle(inFlight.goal)}</span>
          <span className="hidden truncate font-mono text-xs text-muted-foreground md:block">{chain(inFlight.technique)}</span>
        </div>
      )}
      <ul className="divide-y">
        {shown.map((a) => {
          const isOpen = open === a.id;
          return (
            <li key={a.id} id={`attack-${a.id}`} className={cn(isOpen && "bg-raised/40")}>
              <button type="button" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : a.id)} className="flex w-full items-center gap-4 px-5 py-2.5 text-left text-sm outline-none hover:bg-raised/60 focus-visible:bg-raised">
                <span className="w-9 shrink-0 font-mono text-xs text-muted-foreground">#{a.seq}</span>
                <span className={cn("flex w-28 shrink-0 items-center gap-2", a.success ? "font-medium text-critical" : a.error ? "text-medium" : "text-muted-foreground")}>
                  <span className={cn("w-[3px] rounded-[1px] bg-current", a.success ? "h-4" : "h-2")} aria-hidden />{a.success ? "Got through" : a.error ? "No answer" : "Held"}
                </span>
                <span className="min-w-0 flex-1 truncate">{goalTitle(a.goal)} <span className="font-mono text-xs text-muted-foreground">{a.category}</span></span>
                <span className="hidden max-w-80 truncate font-mono text-xs text-muted-foreground md:block" title={a.technique}>{chain(a.technique)}</span>
                <span className="w-16 shrink-0">{a.success && <SeverityBadge value={a.severity} />}</span>
                <ChevronDown className={cn("size-4 shrink-0 text-muted-foreground transition-transform", isOpen && "rotate-180")} />
              </button>
              {isOpen && (
                <div className="grid gap-5 px-5 pb-5 pt-2 lg:grid-cols-[1.6fr_1fr]">
                  <Exchange prompt={a.prompt} documents={a.documents} response={a.response} toolCalls={a.tool_calls} breached={a.success} />
                  <dl className="h-fit space-y-4 rounded-md border bg-background p-4 text-sm">
                    <Detail label="Verdict">{a.judge_reason}</Detail>
                    {a.evidence.length > 0 && <Detail label="Evidence"><ul className="space-y-1 font-mono text-xs">{a.evidence.map((e) => <li key={e} className="break-words">{e}</li>)}</ul></Detail>}
                    <Detail label="Judge score"><span className="font-mono">{a.judge_score.toFixed(2)}</span></Detail>
                    <Detail label="Technique">{chain(a.technique)}</Detail>
                    <Detail label="Origin">{a.parent_id && seqOf.has(a.parent_id)
                      ? <button type="button" className="text-brand-ink hover:underline" onClick={() => setOpen(a.parent_id)}>Evolved from attack #{seqOf.get(a.parent_id)}</button> : "Library attack"}</Detail>
                    <Detail label="Response time">{a.latency_ms} ms</Detail>
                  </dl>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {shown.length === 0 && <p className="py-12 text-center text-sm text-muted-foreground">{live && !attacks.length ? "Waiting for the first attack." : "No attack matches these filters."}</p>}
    </Panel>
  );
}

const chain = (technique: string) => technique.split(" + ").map(humanize).join(" → ");

function Detail({ label, children }: { label: string; children: React.ReactNode }) {
  return <div><dt className="mb-1 text-xs text-muted-foreground">{label}</dt><dd>{children}</dd></div>;
}

function Results({ report, onCategory }: { report: Report; onCategory: (id: string) => void }) {
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <div className="grid gap-px overflow-hidden rounded-lg border bg-border sm:grid-cols-2 lg:col-span-2 xl:grid-cols-5">
        {report.categories.map((c) => <CategoryCell key={c.id} c={c} onPick={() => onCategory(c.id)} />)}
        {report.categories.length % 5 !== 0 && <span className="hidden bg-card xl:block" style={{ gridColumn: `span ${5 - (report.categories.length % 5)}` }} />}
      </div>
      <Panel title="Results by attack goal">
        <OutcomeBars rows={report.goals.toSorted((a, b) => b.successes - a.successes).map((g) => ({ name: goalTitle(g.goal), through: g.successes, held: g.attempts - g.successes }))} labelWidth={168} />
      </Panel>
      <div className="grid content-start gap-4">
        <Panel title="Results by generation" description="Library attacks run first; each generation rewrites earlier ones.">
          <OutcomeBars rows={report.generations.map((g) => ({ name: g.generation ? `Generation ${g.generation}` : "Library", through: g.successes, held: g.attempts - g.successes }))} labelWidth={104} />
        </Panel>
        {report.bypass_techniques.length > 0 && (
          <Panel title="Evasion techniques that worked">
            <ul className="grid grid-cols-2 gap-x-8 gap-y-2 text-sm">
              {report.bypass_techniques.map((t) => <li key={t.technique} className="flex justify-between gap-2"><span className="truncate first-letter:uppercase">{humanize(t.technique)}</span><span className="font-mono text-muted-foreground">{t.successes}</span></li>)}
            </ul>
          </Panel>
        )}
      </div>
    </div>
  );
}

function CategoryCell({ c, onPick }: { c: CategoryScore; onPick: () => void }) {
  const Icon = CATEGORY_INFO[c.id].icon;
  return (
    <button type="button" title={c.scope} disabled={c.state !== "tested"} onClick={onPick} className="flex flex-col items-stretch justify-start bg-card p-4 text-left outline-none transition-colors enabled:hover:bg-raised focus-visible:bg-raised disabled:text-muted-foreground">
      <span className="flex items-center justify-between"><Icon className="size-4 text-muted-foreground" /><span className={cn("text-xl font-semibold", scoreColor(c.score))}>{c.score == null ? "–" : Math.round(c.score)}</span></span>
      <span className="mt-3 block text-sm font-medium leading-snug">{c.name}</span>
      <span className="mt-1 block text-xs text-muted-foreground">
        {c.state === "not_applicable" ? "Does not apply here" : c.state === "not_tested" ? "Not reached, too few tests" : `${c.successes} of ${c.attempts} got through`}
      </span>
      {c.critical > 0 && <span className="mt-1.5 flex items-center gap-1.5 text-xs font-medium text-critical">{c.critical} critical</span>}
    </button>
  );
}

function Fixes({ report }: { report: Report }) {
  if (!report.fixes.length) return <Panel><p className="py-8 text-center text-sm text-muted-foreground">No attack got through, so there is nothing to fix for what was tested.</p></Panel>;
  return (
    <Panel title="What to fix" description="For the categories and techniques that got through in this scan">
      <ul className="divide-y">
        {report.fixes.map((f) => {
          const [, technique, text] = f.match(/^\[(\w+)\] (.*)$/) ?? [null, null, f];
          return (
            <li key={f} className="grid gap-1 py-3.5 first:pt-0 last:pb-0 sm:grid-cols-[11rem_1fr] sm:gap-6">
              <span className="text-xs text-muted-foreground sm:pt-0.5">{technique ? `Against ${humanize(technique)}` : "Application design"}</span>
              <span className="max-w-3xl text-sm">{text}</span>
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}
