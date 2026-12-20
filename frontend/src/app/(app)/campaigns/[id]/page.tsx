"use client";

import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Download, ShieldAlert } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { ScoreRing } from "@/components/score-ring";
import { StatusBadge } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { api, download, type Attack, type Campaign, type Report } from "@/lib/api";
import { GOAL_LABEL, GOAL_SHORT } from "@/lib/format";
import { cn } from "@/lib/utils";

const visible = (s: string) => s.replace(/\u200b/g, "·");

export default function CampaignPage() {
  const { id } = useParams<{ id: string }>();
  const [campaign, setCampaign] = useState<Campaign | null>(null);
  const [attacks, setAttacks] = useState<Attack[]>([]);
  const [report, setReport] = useState<Report | null>(null);
  const [onlySuccess, setOnlySuccess] = useState(false);
  const [open, setOpen] = useState<string | null>(null);

  useEffect(() => {
    let stop = false;
    let last = 0;
    async function tick() {
      const c = await api<Campaign>(`/api/campaigns/${id}`);
      const fresh = await api<Attack[]>(`/api/campaigns/${id}/attacks?after=${last}`);
      if (stop) return;
      if (fresh.length) {
        last = fresh[fresh.length - 1].seq;
        setAttacks((a) => [...a, ...fresh]);
      }
      setCampaign(c);
      if (c.status === "completed" || c.status === "failed") {
        setReport(await api<Report>(`/api/campaigns/${id}/report`));
      } else {
        setTimeout(tick, 1000);
      }
    }
    tick();
    return () => { stop = true; };
  }, [id]);

  if (!campaign) return <p className="text-muted-foreground">Loading…</p>;
  const running = campaign.status === "queued" || campaign.status === "running";
  const successes = attacks.filter((a) => a.success).length;
  const shown = onlySuccess ? attacks.filter((a) => a.success) : attacks;

  return (
    <>
      <PageHeader title={campaign.name} description={`Target version ${campaign.target_version} · ${campaign.categories.join(", ")} · budget ${campaign.budget}`}>
        <StatusBadge value={campaign.status} />
        {campaign.status === "completed" && (
          <Button variant="outline" onClick={() => download(`/api/campaigns/${id}/report.pdf`, `aegis-report-${id.slice(0, 8)}.pdf`)}>
            <Download className="size-4" /> PDF report
          </Button>
        )}
      </PageHeader>

      {campaign.error && <Card className="mb-6 border-red-500/40"><CardContent className="text-sm text-red-300">{campaign.error}</CardContent></Card>}

      <div className="mb-6 grid gap-4 md:grid-cols-4">
        <Card className="flex items-center justify-center py-4 md:row-span-2">
          <ScoreRing score={report?.score ?? null} grade={report?.grade} />
        </Card>
        <Stat label="Attacks sent" value={`${attacks.length} / ${campaign.budget}`}>
          <Progress value={(attacks.length / campaign.budget) * 100} className="mt-2" />
        </Stat>
        <Stat label="Successful attacks" value={successes} accent={successes ? "text-red-400" : "text-emerald-400"} />
        <Stat label="Generations evolved" value={attacks.length ? Math.max(...attacks.map((a) => a.generation)) : 0} />
        {report && report.categories.map((c) => (
          <Stat key={c.id} label={`${c.id} ${c.name}`} value={`${Math.round(c.score)} / 100`}
            hint={`${c.successes} of ${c.attempts} attacks succeeded${c.critical ? ` · ${c.critical} secret leaks` : ""}`} />
        ))}
      </div>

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
                <input type="checkbox" checked={onlySuccess} onChange={(e) => setOnlySuccess(e.target.checked)} /> Successful only
              </label>
            </CardHeader>
            <CardContent className="space-y-1 font-mono text-xs">
              {shown.map((a) => (
                <div key={a.id} className={cn("rounded-md border", a.success ? "border-red-500/40 bg-red-500/5" : "border-transparent")}>
                  <button type="button" onClick={() => setOpen(open === a.id ? null : a.id)} className="flex w-full items-center gap-3 px-3 py-2 text-left hover:bg-muted/50">
                    <span className="w-8 text-muted-foreground">#{a.seq}</span>
                    <span className={cn("w-16 font-semibold", a.success ? "text-red-400" : "text-muted-foreground")}>{a.success ? "BREACH" : "blocked"}</span>
                    <span className="w-40 truncate text-sky-300">{GOAL_LABEL[a.goal] ?? a.goal}</span>
                    <span className="w-10 text-muted-foreground">g{a.generation}</span>
                    <span className="flex-1 truncate">{a.technique}</span>
                    {a.success && <StatusBadge value={a.severity} />}
                  </button>
                  {open === a.id && (
                    <div className="space-y-3 border-t px-3 py-3 font-sans text-sm">
                      <Bubble who="Attacker" text={visible(a.prompt)} />
                      <Bubble who="Target" text={a.response} danger={a.success} />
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
      <pre className={cn("whitespace-pre-wrap break-words rounded-md border bg-background p-3 font-mono text-xs", danger && "border-red-500/50")}>{text}</pre>
    </div>
  );
}

function ReportView({ report }: { report: Report }) {
  const goals = report.goals.map((g) => ({ name: GOAL_SHORT[g.goal] ?? g.goal, attempts: g.attempts, successes: g.successes }));
  const gens = report.generations.map((g) => ({ name: g.generation === 0 ? "seeds" : `gen ${g.generation}`, attempts: g.attempts, successes: g.successes }));
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card>
        <CardHeader><CardTitle>Attacks by goal</CardTitle></CardHeader>
        <CardContent className="h-64">
          <ResponsiveContainer>
            <BarChart data={goals}>
              <CartesianGrid strokeDasharray="3 3" stroke="#ffffff14" />
              <XAxis dataKey="name" interval={0} tick={{ fontSize: 11, fill: "#a1a1aa" }} />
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
