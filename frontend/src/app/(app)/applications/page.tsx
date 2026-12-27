"use client";

import Link from "next/link";
import { useState } from "react";
import { AppWindow, LoaderCircle, MoreHorizontal, Plug, Plus, Radar, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { AddApplication } from "@/components/add-application";
import { PageHeader, Panel } from "@/components/page-header";
import { ScoreBar } from "@/components/score";
import { useSession } from "@/components/session";
import { RiskBadge } from "@/components/severity";
import { OwaspStrip } from "@/components/signature";
import { EmptyState, ErrorState, PageSkeleton } from "@/components/states";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { api, type Campaign, type Target, type Vulnerability } from "@/lib/api";
import { timeAgo } from "@/lib/format";
import { latestScans, riskLevel } from "@/lib/insights";
import { useApi } from "@/lib/use-api";
import { cn } from "@/lib/utils";

const KIND = { chat: "Chatbot", rag: "RAG", agent: "Agent" };
type Check = { ok: boolean; reply?: string; error?: string; latency_ms?: number } | "checking";

const host = (url: string) => (URL.canParse(url) ? new URL(url).host : url);

export default function ApplicationsPage() {
  const { canEdit } = useSession();
  const targets = useApi<Target[]>("/api/targets");
  const scans = useApi<Campaign[]>("/api/campaigns");
  const vulns = useApi<Vulnerability[]>("/api/vulnerabilities");
  const [adding, setAdding] = useState(false);
  const [deleting, setDeleting] = useState<Target | null>(null);
  const [checks, setChecks] = useState<Record<string, Check>>({});

  async function check(t: Target) {
    setChecks((c) => ({ ...c, [t.id]: "checking" }));
    const r = await api<Exclude<Check, string>>(`/api/targets/${t.id}/ping`, { method: "POST" }).catch((e: Error) => ({ ok: false, error: e.message, latency_ms: undefined, reply: undefined }));
    setChecks((c) => ({ ...c, [t.id]: r }));
    if (r.ok) toast.success(`${t.name} answered in ${r.latency_ms} ms`, { description: r.reply });
    else toast.error(`${t.name} did not answer`, { description: r.error });
  }

  async function remove(t: Target) {
    try {
      await api(`/api/targets/${t.id}`, { method: "DELETE" });
      toast.success(`${t.name} deleted`);
      targets.reload(); scans.reload(); vulns.reload();
    } catch (e) {
      toast.error((e as Error).message);
    }
    setDeleting(null);
  }

  const error = targets.error ?? scans.error ?? vulns.error;
  const ready = targets.data && scans.data && vulns.data;
  const latest = latestScans(scans.data ?? []);
  const add = canEdit && <Button onClick={() => setAdding(true)}><Plus /> Add application</Button>;

  return (
    <>
      <PageHeader title="Applications" description="The chatbots, RAG systems and agents you test.">{add}</PageHeader>
      {error && <ErrorState message={error} retry={() => { targets.reload(); scans.reload(); vulns.reload(); }} />}
      {!error && !ready && <PageSkeleton />}
      {ready && targets.data!.length === 0 && (
        <Panel><EmptyState icon={AppWindow} title="No application yet" text="Connect a chatbot, a RAG system or an agent to start testing it.">{add}</EmptyState></Panel>
      )}
      {ready && (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {targets.data!.map((t) => {
            const scan = latest.get(t.id);
            const open = vulns.data!.filter((v) => v.target.id === t.id && v.status === "open").length;
            return (
              <article key={t.id} className="flex flex-col rounded-lg border bg-card">
                <div className="flex items-start justify-between gap-3 p-5 pb-4">
                  <div className="min-w-0">
                    <h2 className="truncate font-medium">{t.name}</h2>
                    <p className="mt-1 line-clamp-2 text-sm text-muted-foreground">{t.description || t.url}</p>
                  </div>
                  <Connection target={t} check={checks[t.id]} scans={scans.data!} />
                </div>
                <dl className="grid grid-cols-2 gap-x-6 gap-y-4 border-t px-5 py-4 text-sm">
                  <Fact label="Security score"><ScoreBar score={scan?.score} /></Fact>
                  <Fact label="Risk level"><RiskBadge value={riskLevel(t, scans.data!, vulns.data!)} /></Fact>
                  <Fact label="Open vulnerabilities">{scan ? <Link className="hover:text-brand-ink" href={`/vulnerabilities?target=${t.id}`}>{open}</Link> : "–"}</Fact>
                  <Fact label="Last scan">{scan ? <Link className="hover:text-brand-ink" href={`/scans/${scan.id}`}>{timeAgo(scan.finished_at!)}</Link> : "Never"}</Fact>
                  <Fact label="Technology">{KIND[t.kind]}, <span className="font-mono text-xs">{t.version}</span></Fact>
                  <Fact label="Provider"><span className="font-mono text-xs">{t.is_demo ? "Aegis sandbox" : `${host(t.url)}${t.model ? ` ${t.model}` : ""}`}</span></Fact>
                </dl>
                <div className="mt-auto flex items-center gap-2 border-t px-5 py-3">
                  <OwaspStrip categories={scan?.summary.categories} />
                  {canEdit && (
                    <div className="ml-auto flex gap-1.5">
                      <Button size="sm" variant="outline" asChild><Link href={`/scans/new?target=${t.id}`}><Radar /> Scan</Link></Button>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild><Button size="icon-sm" variant="ghost" aria-label={`More actions for ${t.name}`}><MoreHorizontal /></Button></DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="w-48">
                          <DropdownMenuItem onSelect={() => check(t)}><Plug /> Test connection</DropdownMenuItem>
                          <DropdownMenuItem asChild><Link href={`/scans?target=${t.id}`}><Radar /> Scan history</Link></DropdownMenuItem>
                          {!t.is_demo && <DropdownMenuItem variant="destructive" onSelect={() => setDeleting(t)}><Trash2 /> Delete</DropdownMenuItem>}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
      <AddApplication open={adding} onOpenChange={setAdding} onAdded={(t) => { targets.reload(); check(t); }} />
      <Dialog open={!!deleting} onOpenChange={(v) => !v && setDeleting(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete {deleting?.name}?</DialogTitle>
            <DialogDescription>Its scans, reports and vulnerabilities are deleted too. This cannot be undone.</DialogDescription>
          </DialogHeader>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setDeleting(null)}>Cancel</Button>
            <Button variant="destructive" onClick={() => remove(deleting!)}>Delete application</Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return <div className="min-w-0"><dt className="mb-1 text-xs text-muted-foreground">{label}</dt><dd className="truncate">{children}</dd></div>;
}

/** Aegis never contacts an application by itself: the status comes from a manual test, or else from the last scan. */
function Connection({ target, check, scans }: { target: Target; check?: Check; scans: Campaign[] }) {
  const last = scans.find((c) => c.target_id === target.id && c.finished_at);
  let label = "Not tested", dot = "bg-input";
  if (check === "checking") return <span className="flex items-center gap-1.5 text-xs text-muted-foreground"><LoaderCircle className="size-3 animate-spin" /> Testing</span>;
  if (check ? check.ok : last && last.status !== "failed") { label = "Connected"; dot = "bg-signal"; }
  else if (check || last) { label = "Unreachable"; dot = "bg-critical"; }
  else if (target.is_demo) { label = "Built in"; dot = "bg-signal"; }
  return <span className="flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground"><span className={cn("size-1.5 rounded-full", dot)} /> {label}</span>;
}
