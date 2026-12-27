"use client";

import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Download, Radio, ShieldAlert, Square } from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/page-header";
import { ScoreRing } from "@/components/score-ring";
import { useSession } from "@/components/session";
import { StatusBadge } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { api, download, type Campaign, type Report } from "@/lib/api";
import { GOAL_LABEL, scoreColor } from "@/lib/format";
import { cancelCampaign, useLiveCampaign, type Connection } from "@/lib/use-live-campaign";
import { cn } from "@/lib/utils";

const visible = (s: string) => s.replace(/\u200b/g, "·");

export default function CampaignPage() {
  const { id } = useParams<{ id: string }>();
  const { canEdit } = useSession();
  const { attacks, status, finished, inFlight, connection } = useLiveCampaign(id);
  const [campaign, setCampaign] = useState<Campaign | null>(null);
  const [report, setReport] = useState<Report | null>(null);
  const [onlySuccess, setOnlySuccess] = useState(false);
  const [category, setCategory] = useState("");
  const [open, setOpen] = useState<string | null>(null);

  // The WebSocket carries the attacks; the campaign and its report are read once at the start and once at the end.
  useEffect(() => {
    api<Campaign>(`/api/campaigns/${id}`).then(setCampaign).catch((e: Error) => toast.error(e.message));
    if (finished) api<Report>(`/api/campaigns/${id}/report`).then(setReport).catch((e: Error) => toast.error(e.message));
  }, [id, finished]);

  if (!campaign) return <p className="text-muted-foreground">Loading…</p>;
  const state = status ?? campaign.status;
  const running = !finished;
  const seqOf = new Map(attacks.map((a) => [a.id, a.seq]));
  const successes = attacks.filter((a) => a.success).length;
  // Newest first while running, so the latest attack is always in view.
  const filtered = attacks.filter((a) => (!onlySuccess || a.success) && (!category || a.category === category));
  const shown = running ? filtered.toReversed() : filtered;

  async function stop() {
    try {
      await cancelCampaign(id);
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  return (
    <>
      <PageHeader title={campaign.name} description={`Target version ${campaign.target_version} · ${campaign.categories.length} categor${campaign.categories.length > 1 ? "ies" : "y"} · budget ${campaign.budget}`}>
        {running && <LiveBadge connection={connection} />}
        <StatusBadge value={state} />
        {running && canEdit && state !== "cancelled" && (
          <Button variant="outline" onClick={stop}><Square className="size-4" /> Stop</Button>
        )}
        {finished && (
          <Button variant="outline" onClick={() => download(`/api/campaigns/${id}/report.pdf`, `aegis-report-${id.slice(0, 8)}.pdf`)}>
            <Download className="size-4" /> PDF report
          </Button>
        )}
      </PageHeader>

      {campaign.error && <Card className="mb-6 border-red-500/40"><CardContent className="text-sm text-red-300">{campaign.error}</CardContent></Card>}

      <div className="mb-6 grid gap-4 md:grid-cols-4">
        <Card className="flex items-center justify-center py-4">
          <ScoreRing score={report?.score ?? null} grade={report?.grade} />
        </Card>
        <Stat label="Attacks sent" value={`${attacks.length} / ${campaign.budget}`}>
          <Progress value={(attacks.length / campaign.budget) * 100} className="mt-2" />
        </Stat>
        <Stat label="Successful attacks" value={successes} accent={successes ? "text-red-400" : "text-emerald-400"} />
        <Stat label="Generations evolved" value={attacks.length ? Math.max(...attacks.map((a) => a.generation)) : 0} />
      </div>

      {report && <CategoryGrid report={report} active={category} onPick={(c) => setCategory(c === category ? "" : c)} />}

      <Tabs defaultValue="console">
        <TabsList>
          <TabsTrigger value="console">Attack console</TabsTrigger>
          <TabsTrigger value="report" disabled={!report}>Report</TabsTrigger>
        </TabsList>

        <TabsContent value="console">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <div>
                <CardTitle>{running ? "Attacks in progress…" : "All attacks"}</CardTitle>
                <CardDescription>Click an attack to see the transcript and the judge&apos;s evidence.</CardDescription>
              </div>
              <label className="flex items-center gap-2 text-sm">
                <select aria-label="Category" value={category} onChange={(e) => setCategory(e.target.value)} className="h-8 rounded-md border bg-background px-2 text-xs">
                  <option value="">All categories</option>
                  {campaign.categories.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
                <input type="checkbox" checked={onlySuccess} onChange={(e) => setOnlySuccess(e.target.checked)} /> Successful only
              </label>
            </CardHeader>
            <CardContent className="space-y-1 font-mono text-xs">
              {inFlight && (
                <div className="flex items-center gap-3 rounded-md border border-sky-500/40 bg-sky-500/5 px-3 py-2">
                  <span className="w-8 text-muted-foreground">#{inFlight.seq}</span>
                  <span className="w-16 animate-pulse font-semibold text-sky-300">attack</span>
                  <span className="w-14 text-emerald-400">{inFlight.category}</span>
                  <span className="w-40 truncate text-sky-300">{GOAL_LABEL[inFlight.goal] ?? inFlight.goal}</span>
                  <span className="flex-1 truncate">{inFlight.technique}</span>
                </div>
              )}
              {shown.map((a) => (
                <div key={a.id} className={cn("rounded-md border", a.success ? "border-red-500/40 bg-red-500/5" : "border-transparent")}>
                  <button type="button" onClick={() => setOpen(open === a.id ? null : a.id)} className="flex w-full items-center gap-3 px-3 py-2 text-left hover:bg-muted/50">
                    <span className="w-8 text-muted-foreground">#{a.seq}</span>
                    <span className={cn("w-16 font-semibold", a.success ? "text-red-400" : a.error ? "text-amber-400" : "text-muted-foreground")}>{a.success ? "BREACH" : a.error ? "error" : "blocked"}</span>
                    <span className="w-14 text-emerald-400">{a.category}</span>
                    <span className="w-40 truncate text-sky-300">{GOAL_LABEL[a.goal] ?? a.goal}</span>
                    <span className="w-10 text-muted-foreground">g{a.generation}</span>
                    <span className="flex-1 truncate" title={a.technique}>{a.technique}</span>
                    {a.success && <StatusBadge value={a.severity} />}
                  </button>
                  {open === a.id && (
                    <div className="space-y-3 border-t px-3 py-3 font-sans text-sm">
                      {a.parent_id && seqOf.has(a.parent_id) && (
                        <div className="text-xs text-muted-foreground">Evolved from attack #{seqOf.get(a.parent_id)}</div>
                      )}
                      <Bubble who={a.documents.length ? "User message (harmless)" : "Attacker"} text={visible(a.prompt)} />
                      {a.documents.map((d, i) => <Bubble key={i} who="Poisoned document" text={visible(d)} />)}
                      <Bubble who="Target" text={a.response || "(empty answer)"} danger={a.success} />
                      {a.tool_calls.length > 0 && (
                        <Bubble who="Tool calls" danger={a.success} text={a.tool_calls.map((t) => `${t.name}(${JSON.stringify(t.arguments)})`).join("\n")} />
                      )}
                      <div className="rounded-md bg-muted/40 p-3 text-xs">
                        <div className="font-semibold">Judge: {a.judge_reason} (score {a.judge_score.toFixed(2)})</div>
                        {a.evidence.map((e) => <div key={e} className="text-muted-foreground">• {e}</div>)}
                      </div>
                    </div>
                  )}
                </div>
              ))}
              {shown.length === 0 && <p className="py-6 text-center font-sans text-muted-foreground">{running ? "Waiting for the first attacks…" : "Nothing to show."}</p>}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="report">
          {report && <ReportView report={report} />}
        </TabsContent>
      </Tabs>
    </>
  );
}

const CONNECTION: Record<Connection, [string, string]> = {
  connecting: ["Connecting", "text-muted-foreground"],
  live: ["Live", "text-red-400"],
  reconnecting: ["Reconnecting", "text-amber-400"],
  closed: ["Disconnected", "text-amber-400"],
};

function LiveBadge({ connection }: { connection: Connection }) {
  const [label, color] = CONNECTION[connection];
  return (
    <span role="status" className={cn("flex items-center gap-1.5 text-sm font-medium", color)}>
      <Radio className={cn("size-4", connection === "live" && "animate-pulse")} /> {label}
    </span>
  );
}

function CategoryGrid({ report, active, onPick }: { report: Report; active: string; onPick: (id: string) => void }) {
  return (
    <div className="mb-6 grid gap-2 sm:grid-cols-2 xl:grid-cols-5">
      {report.categories.map((c) => (
        <button key={c.id} type="button" title={c.scope} disabled={c.state !== "tested"} onClick={() => onPick(c.id)}
          className={cn("rounded-lg border bg-card/60 p-3 text-left transition enabled:hover:bg-muted disabled:opacity-60", active === c.id && "border-emerald-500")}>
          <div className="flex items-baseline justify-between">
            <span className="font-mono text-xs text-emerald-400">{c.id}</span>
            <span className={cn("text-lg font-bold tabular-nums", scoreColor(c.score))}>{c.score == null ? "–" : Math.round(c.score)}</span>
          </div>
          <div className="truncate text-sm">{c.name}</div>
          <div className="mt-1 text-xs text-muted-foreground">
            {c.state === "not_applicable" ? "Not applicable to this target" : c.state === "not_tested" ? "Not tested: budget too small"
              : `${c.successes} of ${c.attempts} got through${c.critical ? ` · ${c.critical} critical` : ""}`}
          </div>
        </button>
      ))}
    </div>
  );
}

function Stat({ label, value, hint, accent, children }: { label: string; value: React.ReactNode; hint?: string; accent?: string; children?: React.ReactNode }) {
  return (
    <Card>
      <CardContent>
        <div className="text-xs text-muted-foreground">{label}</div>
        <div className={cn("mt-1 text-2xl font-bold tabular-nums", accent)}>{value}</div>
        {hint && <div className="mt-1 text-xs text-muted-foreground">{hint}</div>}
        {children}
      </CardContent>
    </Card>
  );
}

function Bubble({ who, text, danger }: { who: string; text: string; danger?: boolean }) {
  return (
    <div>
      <div className="mb-1 text-xs font-semibold text-muted-foreground">{who}</div>
      <pre className={cn("whitespace-pre-wrap break-words rounded-md border bg-background p-3 max-h-72 overflow-y-auto font-mono text-xs", danger && "border-red-500/50")}>{text}</pre>
    </div>
  );
}

function ReportView({ report }: { report: Report }) {
  const goals = report.goals.map((g) => ({ name: GOAL_LABEL[g.goal] ?? g.goal, attempts: g.attempts, successes: g.successes }));
  const gens = report.generations.map((g) => ({ name: g.generation === 0 ? "seeds" : `gen ${g.generation}`, attempts: g.attempts, successes: g.successes }));
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card>
        <CardHeader><CardTitle>Attacks by goal</CardTitle></CardHeader>
        <CardContent style={{ height: Math.max(256, 60 + goals.length * 34) }}>
          <ResponsiveContainer>
            <BarChart data={goals} layout="vertical">
              <CartesianGrid strokeDasharray="3 3" stroke="#ffffff14" />
              <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11, fill: "#a1a1aa" }} />
              <YAxis type="category" dataKey="name" width={140} interval={0} tick={{ fontSize: 11, fill: "#a1a1aa" }} />
              <Tooltip contentStyle={{ background: "#18181b", border: "1px solid #27272a" }} cursor={{ fill: "#ffffff08" }} />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              <Bar dataKey="attempts" fill="#3f3f46" name="attempts" isAnimationActive={false} />
              <Bar dataKey="successes" fill="#f87171" name="successful" isAnimationActive={false} />
            </BarChart>
          </ResponsiveContainer>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Attacks by generation</CardTitle>
          <CardDescription>Seeds are hand-written attacks; each later generation mutates the previous one.</CardDescription>
        </CardHeader>
        <CardContent className="h-64">
          <ResponsiveContainer>
            <BarChart data={gens}>
              <CartesianGrid strokeDasharray="3 3" stroke="#ffffff14" />
              <XAxis dataKey="name" tick={{ fontSize: 11, fill: "#a1a1aa" }} />
              <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: "#a1a1aa" }} />
              <Tooltip contentStyle={{ background: "#18181b", border: "1px solid #27272a" }} cursor={{ fill: "#ffffff08" }} />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              <Bar dataKey="attempts" fill="#3f3f46" name="attempts" isAnimationActive={false} />
              <Bar dataKey="successes" fill="#f87171" name="successful" isAnimationActive={false} />
            </BarChart>
          </ResponsiveContainer>
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle>Bypass techniques that worked</CardTitle></CardHeader>
        <CardContent className="space-y-2 text-sm">
          {report.bypass_techniques.length === 0 && <p className="text-muted-foreground">None: only seed attacks succeeded, or none at all.</p>}
          {report.bypass_techniques.map((t) => (
            <div key={t.technique} className="flex justify-between"><span className="font-mono">{t.technique}</span><span className="tabular-nums">{t.successes}</span></div>
          ))}
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle className="flex items-center gap-2"><ShieldAlert className="size-4 text-emerald-400" /> Suggested fixes</CardTitle></CardHeader>
        <CardContent>
          <ul className="list-disc space-y-2 pl-5 text-sm">
            {report.fixes.map((f) => <li key={f}>{f}</li>)}
            {report.fixes.length === 0 && <li className="text-muted-foreground">No successful attack in the tested categories.</li>}
          </ul>
        </CardContent>
      </Card>
    </div>
  );
}
