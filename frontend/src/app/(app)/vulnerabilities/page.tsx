"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { Bug, FlaskConical, LoaderCircle, Radar, RotateCw, Search } from "lucide-react";
import { toast } from "sonner";
import { PageHeader, Panel } from "@/components/page-header";
import { Exchange } from "@/components/payload";
import { useSession } from "@/components/session";
import { SeverityBadge, severityFill } from "@/components/severity";
import { EmptyState, ErrorState, PageSkeleton } from "@/components/states";
import { StatusBadge } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { api, type PlaygroundResult, type Severity, type Vulnerability } from "@/lib/api";
import { humanize, percent, timeAgo } from "@/lib/format";
import { bySeverity, saveDraft } from "@/lib/insights";
import { GOAL_INFO, goalTitle } from "@/lib/knowledge";
import { useApi } from "@/lib/use-api";
import { cn } from "@/lib/utils";

const RISK_HELP = "From 0 to 10. The severity sets the ceiling; half of the score depends on how often the attack worked in the latest scan.";

function Vulnerabilities() {
  const params = useSearchParams();
  const router = useRouter();
  const { data, error, reload } = useApi<Vulnerability[]>("/api/vulnerabilities");
  const [query, setQuery] = useState("");
  const [severity, setSeverity] = useState<Severity | "">("");
  const [status, setStatus] = useState("");
  const [target, setTarget] = useState(params.get("target") ?? "");
  const [category, setCategory] = useState("");
  const openId = params.get("id");

  if (error) return <ErrorState message={error} retry={reload} />;
  if (!data) return <PageSkeleton />;
  if (data.length === 0) {
    return (
      <Panel><EmptyState icon={Bug} title="No vulnerability found yet" text="Attacks that get through during a scan are grouped here, with their evidence and a fix.">
        <Button asChild><Link href="/scans/new"><Radar /> New scan</Link></Button>
      </EmptyState></Panel>
    );
  }

  const q = query.trim().toLowerCase();
  const matches = data.filter((v) => (!status || v.status === status) && (!target || v.target.id === target) && (!category || v.category === category)
    && (!q || `${goalTitle(v.goal)} ${v.target.name} ${v.category} ${v.category_name}`.toLowerCase().includes(q)));
  const shown = matches.filter((v) => !severity || v.severity === severity);
  const targets = [...new Map(data.map((v) => [v.target.id, v.target.name]))];
  const categories = [...new Map(data.map((v) => [v.category, v.category_name]))].sort();
  const show = (id: string | null) => router.replace(id ? `/vulnerabilities?id=${id}` : "/vulnerabilities", { scroll: false });

  return (
    <>
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4" role="group" aria-label="Filter by severity">
        {bySeverity(matches).map((r) => (
          <button key={r.severity} type="button" aria-pressed={severity === r.severity} onClick={() => setSeverity(severity === r.severity ? "" : r.severity)}
            className={cn("relative overflow-hidden rounded-lg border bg-card p-4 text-left outline-none transition-colors hover:border-input focus-visible:ring-3 focus-visible:ring-ring/50", severity === r.severity && "border-brand bg-brand/10")}>
            <span className={cn("absolute inset-x-0 top-0 h-0.5", severityFill(r.severity), !r.count && "opacity-25")} />
            <SeverityBadge value={r.severity} />
            <span className="mt-2 block text-2xl font-semibold">{r.count}</span>
          </button>
        ))}
      </div>

      <div className="mb-4 flex flex-wrap gap-2">
        <span className="relative min-w-56 flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input aria-label="Search vulnerabilities" placeholder="Search" value={query} onChange={(e) => setQuery(e.target.value)} className="h-9 bg-background pl-9" />
        </span>
        <NativeSelect aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value)}><option value="">Any status</option><option value="open">Open</option><option value="not_reproduced">Not reproduced</option></NativeSelect>
        <NativeSelect aria-label="Application" value={target} onChange={(e) => setTarget(e.target.value)} className="max-w-56"><option value="">All applications</option>{targets.map(([id, n]) => <option key={id} value={id}>{n}</option>)}</NativeSelect>
        <NativeSelect aria-label="Attack category" value={category} onChange={(e) => setCategory(e.target.value)} className="max-w-60"><option value="">All categories</option>{categories.map(([id, n]) => <option key={id} value={id}>{id} {n}</option>)}</NativeSelect>
      </div>

      <Panel flush>
        {shown.length === 0 ? <EmptyState icon={Search} title="Nothing matches these filters" text="Remove a filter or change the search." /> : (
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent [&>th]:text-xs [&>th]:font-normal [&>th]:text-muted-foreground">
                <TableHead className="pl-5">Vulnerability</TableHead><TableHead>Severity</TableHead>
                <TableHead><Tooltip><TooltipTrigger className="underline decoration-dotted underline-offset-4">Risk</TooltipTrigger><TooltipContent>{RISK_HELP}</TooltipContent></Tooltip></TableHead>
                <TableHead>Application</TableHead><TableHead>Status</TableHead><TableHead className="pr-5 text-right">Discovered</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {shown.map((v) => (
                <TableRow key={v.id} className="relative">
                  <TableCell className="pl-5">
                    <button type="button" onClick={() => show(v.id)} className="block text-left font-medium outline-none after:absolute after:inset-0 focus-visible:text-brand-ink">{goalTitle(v.goal)}</button>
                    <span className="text-xs text-muted-foreground"><span className="font-mono">{v.category}</span> {v.category_name}</span>
                  </TableCell>
                  <TableCell><SeverityBadge value={v.severity} /></TableCell>
                  <TableCell className="font-mono text-sm">{v.risk.toFixed(1)}</TableCell>
                  <TableCell className="max-w-52 truncate text-muted-foreground">{v.target.name}</TableCell>
                  <TableCell><StatusBadge value={v.status} /></TableCell>
                  <TableCell className="pr-5 text-right text-xs text-muted-foreground">{timeAgo(v.first_seen)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Panel>
      <Details key={openId} v={data.find((v) => v.id === openId) ?? null} onClose={() => show(null)} />
    </>
  );
}

function Details({ v, onClose }: { v: Vulnerability | null; onClose: () => void }) {
  const { canEdit } = useSession();
  const router = useRouter();
  const [retest, setRetest] = useState<PlaygroundResult | "running" | null>(null);
  if (!v) return null;
  const info = GOAL_INFO[v.goal];
  const x = v.example;
  const draft = { target_id: v.target.id, goal: v.goal, prompt: x.prompt, documents: x.documents };

  async function replay() {
    setRetest("running");
    try {
      setRetest(await api<PlaygroundResult>("/api/playground/run", { method: "POST", body: JSON.stringify(draft) }));
    } catch (e) {
      toast.error((e as Error).message);
      setRetest(null);
    }
  }

  return (
    <Sheet open onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="gap-0 data-[side=right]:w-full data-[side=right]:sm:max-w-2xl">
        <div className="border-b p-6 pr-14">
          <div className="mb-3 flex flex-wrap items-center gap-4"><SeverityBadge value={v.severity} /><StatusBadge value={v.status} /></div>
          <SheetTitle className="text-xl font-semibold tracking-tight">{info.title}</SheetTitle>
          <SheetDescription className="mt-1">{info.description}</SheetDescription>
        </div>
        <div className="flex-1 space-y-7 overflow-y-auto p-6">
          <dl className="grid grid-cols-2 gap-x-6 gap-y-4 text-sm sm:grid-cols-3">
            <Fact label="Application">{v.target.name}</Fact>
            <Fact label="Category">{v.category} {v.category_name}</Fact>
            <Fact label="Risk score"><span className="font-mono">{v.risk.toFixed(1)}</span> of 10</Fact>
            <Fact label="Success, latest scan">{v.latest_successes} of {v.latest_attempts} ({percent(v.latest_successes, v.latest_attempts)})</Fact>
            <Fact label="Success, all scans">{v.successes} of {v.attempts}</Fact>
            <Fact label="Last seen">{timeAgo(v.last_seen)}</Fact>
          </dl>
          {v.status === "not_reproduced" && <p className="rounded-md border border-signal/30 bg-signal/5 p-3 text-sm">The latest scan could not reproduce this problem. That is a good sign, not proof that it is fixed.</p>}
          <Section title="Attack scenario">
            <p className="mb-4 text-sm text-muted-foreground">
              {x.documents.length ? "The user asks an ordinary question. The attack is hidden in a document that the application reads." : "The attacker sends this message directly to the application."}
              {v.techniques.length > 0 && <> Techniques that got through: {v.techniques.map(humanize).join(", ")}.</>}
            </p>
            <Exchange prompt={x.prompt} documents={x.documents} response={x.response} toolCalls={x.tool_calls} breached />
          </Section>
          <Section title="Why the attack succeeded">
            <p className="text-sm text-muted-foreground">{info.why}</p>
            <div className="mt-3 rounded-md border bg-background p-3 text-xs">
              <p className="font-medium">{x.reason}</p>
              <ul className="mt-1.5 space-y-1 font-mono text-muted-foreground">{x.evidence.map((e) => <li key={e} className="break-words">{e}</li>)}</ul>
            </div>
          </Section>
          <Section title="Potential impact"><p className="text-sm text-muted-foreground">{info.impact}</p></Section>
          <Section title="Recommended mitigation">
            <ul className="space-y-2.5 text-sm">{v.fixes.map((f) => <li key={f} className="border-l-2 border-signal/60 pl-3">{f}</li>)}</ul>
          </Section>
          <Link href={`/scans/${v.campaign_id}`} className="text-sm text-brand-ink hover:underline">Open the scan that found it (attack #{x.seq})</Link>
        </div>
        {canEdit && (
          <div className="border-t bg-raised/40 p-4">
            {retest && retest !== "running" && (
              <p role="status" className={cn("mb-3 text-sm", retest.error ? "text-medium" : retest.success ? "text-critical" : "text-signal")}>
                {retest.error ? `The application did not answer: ${retest.judge_reason}` : retest.success ? "Still vulnerable: this attack gets through again." : "This attack no longer gets through. Run a scan to try its variants and update the status."}
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              <Button onClick={replay} disabled={retest === "running"}>{retest === "running" ? <LoaderCircle className="animate-spin" /> : <RotateCw />} Retest this attack</Button>
              <Button variant="outline" asChild><Link href={`/scans/new?target=${v.target.id}&category=${v.category}`}><Radar /> Scan the category</Link></Button>
              <Button variant="ghost" onClick={() => { saveDraft(draft); router.push("/playground"); }}><FlaskConical /> Playground</Button>
            </div>
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return <section><h3 className="mb-2 text-sm font-medium">{title}</h3>{children}</section>;
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return <div><dt className="mb-1 text-xs text-muted-foreground">{label}</dt><dd>{children}</dd></div>;
}

export default function Page() {
  return (
    <>
      <PageHeader title="Vulnerabilities" description="Attacks that got through, grouped by application and type. The status follows the latest scan." />
      <Suspense><Vulnerabilities /></Suspense>
    </>
  );
}
