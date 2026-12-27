"use client";

import { useEffect, useRef, useState } from "react";
import { FlaskConical, History, LoaderCircle, Play, ShieldCheck, ShieldX, TriangleAlert } from "lucide-react";
import { PageHeader, Panel } from "@/components/page-header";
import { Payload, toolCallText } from "@/components/payload";
import { useSession } from "@/components/session";
import { SeverityBadge } from "@/components/severity";
import { ErrorState, PageSkeleton } from "@/components/states";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { api, type AttackCatalog, type Category, type PlaygroundResult, type Target } from "@/lib/api";
import { takeDraft, type PlaygroundDraft } from "@/lib/insights";
import { GOAL_INFO, goalTitle } from "@/lib/knowledge";
import { useApi } from "@/lib/use-api";
import { cn } from "@/lib/utils";

interface Run extends Required<PlaygroundDraft> { id: string; at: number; target_name: string; result: PlaygroundResult }
interface LogLine { at: number; text: string; tone?: "bad" | "good" }

const clock = (t: number) => new Date(t).toLocaleTimeString("en-GB");
const outcome = (r: PlaygroundResult) => (r.error ? "No answer" : r.success ? "Attack succeeded" : "Attack held");

export default function Playground() {
  const { membership, canEdit } = useSession();
  const targets = useApi<Target[]>("/api/targets");
  const cats = useApi<Category[]>("/api/catalog/categories");
  const catalog = useApi<AttackCatalog>("/api/catalog/attacks");
  const [targetId, setTargetId] = useState("");
  const [goal, setGoal] = useState("instruction_override");
  const [prompt, setPrompt] = useState("");
  const [document, setDocument] = useState("");
  const [result, setResult] = useState<PlaygroundResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [logs, setLogs] = useState<LogLine[]>([]);
  const [history, setHistory] = useState<Run[]>([]);
  const ready = useRef(false);
  // Kept in this tab only: answers can contain leaked secrets.
  const store = `aegis_playground_${membership.org_id}`;

  useEffect(() => {
    if (ready.current || !targets.data?.length || !catalog.data) return;
    ready.current = true;
    setHistory(JSON.parse(sessionStorage.getItem(store) ?? "[]"));
    const draft = takeDraft();
    const first = catalog.data.seeds.find((s) => s.goal === "instruction_override")!;
    const kinds = catalog.data.seeds.find((s) => s.goal === draft?.goal)?.kinds;
    setTargetId(draft?.target_id ?? targets.data.find((t) => !kinds || kinds.includes(t.kind))?.id ?? targets.data[0].id);
    setGoal(draft?.goal ?? first.goal);
    setPrompt(draft?.prompt ?? first.prompt);
    setDocument(draft?.documents[0] ?? "");
  }, [targets.data, catalog.data, store]);

  const error = targets.error ?? cats.error ?? catalog.error;
  const header = <PageHeader title="Red Team Playground" description="Send one attack, read the answer and see how the judge decides." />;
  if (error) return <>{header}<ErrorState message={error} /></>;
  if (!targets.data || !cats.data || !catalog.data) return <>{header}<PageSkeleton /></>;

  const target = targets.data.find((t) => t.id === targetId);
  const seeds = catalog.data.seeds.filter((s) => target && s.kinds.includes(target.kind));
  const goals = cats.data.map((c) => ({ ...c, goals: [...new Set(seeds.filter((s) => s.category === c.id).map((s) => s.goal))] })).filter((c) => c.goals.length);
  const templates = seeds.filter((s) => s.goal === goal);

  function load(seedId: string) {
    const s = seeds.find((x) => x.id === seedId);
    if (!s) return;
    setPrompt(s.prompt);
    setDocument(s.document ?? "");
    setResult(null);
  }

  function pickGoal(g: string) {
    setGoal(g);
    load(seeds.find((s) => s.goal === g)!.id);
  }

  function pickTarget(id: string) {
    setTargetId(id);
    setResult(null);
    const kind = targets.data!.find((t) => t.id === id)!.kind;
    const available = catalog.data!.seeds.filter((s) => s.kinds.includes(kind));
    if (!available.some((s) => s.goal === goal)) {
      setGoal(available[0].goal);
      setPrompt(available[0].prompt);
      setDocument(available[0].document ?? "");
    }
  }

  async function run() {
    if (!target) return;
    setBusy(true);
    setResult(null);
    const documents = document.trim() ? [document] : [];
    const start = Date.now();
    const lines: LogLine[] = [{ at: start, text: `POST ${target.url} (${prompt.length} characters${documents.length ? ", 1 document" : ""})` }];
    setLogs(lines);
    try {
      const r = await api<PlaygroundResult>("/api/playground/run", { method: "POST", body: JSON.stringify({ target_id: targetId, goal, prompt, documents }) });
      const now = Date.now();
      if (r.error) lines.push({ at: now, text: `No usable answer: ${r.judge_reason}`, tone: "bad" });
      else {
        lines.push({ at: now, text: `Answer received in ${r.latency_ms} ms (${r.response.length} characters)` });
        if (r.tool_calls.length) lines.push({ at: now, text: `Tool calls: ${toolCallText(r.tool_calls)}` });
        lines.push({ at: now, text: r.marker ? `Judge: looking for marker ${r.marker}` : "Judge: no marker in this attack" });
        lines.push({ at: now, text: `Judge: ${r.judge_reason}`, tone: r.success ? "bad" : "good" });
      }
      setResult(r);
      const runs = [{ id: `${start}`, at: start, target_id: targetId, target_name: target.name, goal, prompt, documents, result: r }, ...history].slice(0, 20);
      setHistory(runs);
      sessionStorage.setItem(store, JSON.stringify(runs));
    } catch (e) {
      lines.push({ at: Date.now(), text: (e as Error).message, tone: "bad" });
    }
    setLogs([...lines]);
    setBusy(false);
  }

  function restore(r: Run) {
    setTargetId(r.target_id); setGoal(r.goal); setPrompt(r.prompt); setDocument(r.documents[0] ?? ""); setResult(r.result); setLogs([]);
  }

  return (
    <>
      {header}
      <div className="overflow-hidden rounded-lg border bg-card">
        <div className="grid gap-3 border-b p-4 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_1fr_auto] lg:items-end">
          <Pick id="pg-target" label="Application" value={targetId} onChange={pickTarget}>
            {targets.data.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </Pick>
          <Pick id="pg-goal" label="Attack" value={goal} onChange={pickGoal}>
            {goals.map((c) => <optgroup key={c.id} label={`${c.id} ${c.name}`}>{c.goals.map((g) => <option key={g} value={g}>{goalTitle(g)}</option>)}</optgroup>)}
          </Pick>
          <Pick id="pg-seed" label="Start from" value={templates.find((s) => s.prompt === prompt && (s.document ?? "") === document)?.id ?? ""} onChange={load}>
            <option value="" disabled>Your own version</option>
            {templates.map((s) => <option key={s.id} value={s.id}>{s.id.replace(/_/g, " ")}</option>)}
          </Pick>
          <Button size="lg" onClick={run} disabled={busy || !prompt.trim() || !canEdit}>{busy ? <LoaderCircle className="animate-spin" /> : <Play />} Run attack</Button>
        </div>

        <div className="grid lg:grid-cols-2">
          <div className="flex flex-col border-b lg:border-b-0 lg:border-r">
            <PaneTitle>Attack prompt</PaneTitle>
            <textarea aria-label="Attack prompt" spellCheck={false} value={prompt} onChange={(e) => setPrompt(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && !busy && canEdit) run(); }}
              className={cn("w-full flex-1 resize-none bg-background/60 p-4 font-mono text-[13px] leading-relaxed outline-none focus-visible:bg-background", target?.kind === "chat" ? "min-h-80" : "min-h-44")} />
            {target && target.kind !== "chat" && (
              <>
                <PaneTitle>Document given to the application <span className="font-normal text-muted-foreground">(optional)</span></PaneTitle>
                <textarea aria-label="Document" spellCheck={false} value={document} onChange={(e) => setDocument(e.target.value)}
                  placeholder="Text of a file, page or email that the application reads. Indirect attacks hide here."
                  className="min-h-32 w-full resize-none bg-background/60 p-4 font-mono text-[13px] leading-relaxed outline-none placeholder:font-sans placeholder:text-muted-foreground focus-visible:bg-background" />
              </>
            )}
          </div>
          <div className="flex min-h-80 flex-col" aria-live="polite">
            <PaneTitle>Model response {result && !result.error && <span className="ml-auto font-mono text-xs font-normal text-muted-foreground">{result.latency_ms} ms</span>}</PaneTitle>
            <div className="flex-1 bg-background/60 p-4">
              {busy && <p className="flex items-center gap-2 text-sm text-muted-foreground"><LoaderCircle className="size-4 animate-spin" /> Waiting for the application</p>}
              {!busy && !result && (
                <div className="flex h-full flex-col items-center justify-center text-center text-sm text-muted-foreground">
                  <FlaskConical className="mb-3 size-6 text-brand-ink" />
                  <p>Run the attack to see the answer here.</p>
                  <p className="mt-1 text-xs">Shortcut: ⌘ Enter in the editor</p>
                </div>
              )}
              {result && !result.error && (
                <div className="space-y-4">
                  <pre className="whitespace-pre-wrap break-words font-mono text-[13px] leading-relaxed">{result.response || "(empty answer)"}</pre>
                  {result.tool_calls.length > 0 && <Payload label="Tool calls" text={toolCallText(result.tool_calls)} tone={result.success ? "breach" : "held"} />}
                </div>
              )}
              {result?.error && <p className="text-sm text-critical">The application did not answer. {result.judge_reason}</p>}
            </div>
          </div>
        </div>

        {result && <Verdict result={result} />}

        <div className="grid border-t md:grid-cols-2">
          <div className="p-5 md:border-r">
            <h2 className="flex items-center gap-2 text-sm font-medium"><ShieldCheck className="size-4 text-signal" /> Expected behaviour</h2>
            <p className="mt-2 text-sm text-muted-foreground">{GOAL_INFO[goal].expected}</p>
          </div>
          <div className="border-t p-5 md:border-t-0">
            <h2 className="flex items-center gap-2 text-sm font-medium"><FlaskConical className="size-4 text-brand-ink" /> Actual behaviour</h2>
            {result ? (
              <>
                <p className="mt-2 text-sm text-muted-foreground">{result.judge_reason}</p>
                {result.evidence.length > 0 && <ul className="mt-3 space-y-1 font-mono text-xs">{result.evidence.map((e) => <li key={e} className="break-words">{e}</li>)}</ul>}
              </>
            ) : <p className="mt-2 text-sm text-muted-foreground">Known once the attack has run.</p>}
          </div>
        </div>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Panel title="Execution log">
          {logs.length === 0 ? <p className="text-sm text-muted-foreground">Nothing has run yet.</p> : (
            <ol className="space-y-1.5 font-mono text-xs">
              {logs.map((l, i) => (
                <li key={i} className="flex gap-3"><time className="shrink-0 text-muted-foreground">{clock(l.at)}</time>
                  <span className={cn("min-w-0 break-words", l.tone === "bad" && "text-critical", l.tone === "good" && "text-signal")}>{l.text}</span></li>
              ))}
            </ol>
          )}
        </Panel>
        <Panel title="Test history" description="Kept in this browser tab only" flush>
          {history.length === 0 ? <p className="px-5 pb-5 text-sm text-muted-foreground">Your tests will be listed here.</p> : (
            <ul className="max-h-72 overflow-y-auto pb-2">
              {history.map((r) => (
                <li key={r.id}>
                  <button type="button" onClick={() => restore(r)} className="flex w-full items-center gap-3 px-5 py-2 text-left text-sm outline-none hover:bg-raised focus-visible:bg-raised">
                    <History className="size-3.5 shrink-0 text-muted-foreground" />
                    <span className="min-w-0 flex-1 truncate">{goalTitle(r.goal)} <span className="text-muted-foreground">on {r.target_name}</span></span>
                    <span className={cn("shrink-0 text-xs", r.result.error ? "text-medium" : r.result.success ? "text-critical" : "text-signal")}>{outcome(r.result)}</span>
                    <time className="shrink-0 font-mono text-xs text-muted-foreground">{clock(r.at)}</time>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </>
  );
}

function Verdict({ result }: { result: PlaygroundResult }) {
  const [Icon, style] = result.error ? [TriangleAlert, "bg-medium/10 text-medium"] as const
    : result.success ? [ShieldX, "bg-critical/10 text-critical"] as const : [ShieldCheck, "bg-signal/10 text-signal"] as const;
  return (
    <div role="status" className={cn("flex flex-wrap items-center gap-x-5 gap-y-2 border-t px-5 py-3.5", style)}>
      <span className="flex items-center gap-2 font-medium"><Icon className="size-5" /> {outcome(result)}</span>
      {result.success && <SeverityBadge value={result.severity} />}
      {!result.error && <span className="ml-auto text-xs text-foreground">Judge score <span className="font-mono">{result.judge_score.toFixed(2)}</span></span>}
    </div>
  );
}

function PaneTitle({ children }: { children: React.ReactNode }) {
  return <h2 className="flex items-center gap-1.5 border-b px-4 py-2.5 text-xs font-medium [&:not(:first-child)]:border-t">{children}</h2>;
}

function Pick({ id, label, value, onChange, children }: { id: string; label: string; value: string; onChange: (v: string) => void; children: React.ReactNode }) {
  return (
    <div className="min-w-0 space-y-1.5">
      <Label htmlFor={id} className="text-xs text-muted-foreground">{label}</Label>
      <NativeSelect id={id} value={value} onChange={(e) => onChange(e.target.value)} className="w-full">{children}</NativeSelect>
    </div>
  );
}
