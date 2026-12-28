"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { Dna, ListChecks, Play } from "lucide-react";
import { toast } from "sonner";
import { PageHeader, Panel } from "@/components/page-header";
import { SeverityBadge } from "@/components/severity";
import { ErrorState, PageSkeleton } from "@/components/states";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Slider } from "@/components/ui/slider";
import { api, type AttackCatalog, type Campaign, type Category, type Target } from "@/lib/api";
import { plural } from "@/lib/format";
import { CATEGORY_INFO } from "@/lib/knowledge";
import { useApi } from "@/lib/use-api";
import { cn } from "@/lib/utils";

const INTENSITY = [
  { name: "Quick", budget: 25, text: "A first look" },
  { name: "Standard", budget: 60, text: "Before a release" },
  { name: "Deep", budget: 150, text: "Looks for rare bypasses" },
];
const STRATEGY = [
  { id: "adaptive", icon: Dna, name: "Adaptive", text: "Attacks that fail are rewritten and tried again. Techniques that work are used more often." },
  { id: "seeds", icon: ListChecks, name: "Baseline", text: "Only the known attacks of the library, once each. Fast, and easy to compare between versions." },
] as const;

function NewScan() {
  const router = useRouter();
  const params = useSearchParams();
  const targets = useApi<Target[]>("/api/targets");
  const cats = useApi<Category[]>("/api/catalog/categories");
  const catalog = useApi<AttackCatalog>("/api/catalog/attacks");
  const [targetId, setTargetId] = useState(params.get("target") ?? "");
  const [selected, setSelected] = useState<string[] | null>(params.get("category") ? [params.get("category")!] : null);
  const [budget, setBudget] = useState(60);
  const [strategy, setStrategy] = useState<"adaptive" | "seeds">("adaptive");
  const [timeout, setTimeoutS] = useState(60);
  const [retries, setRetries] = useState(0);
  const [shield, setShield] = useState(params.get("shield") === "1");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!targetId && targets.data?.length) setTargetId(targets.data[0].id);
  }, [targetId, targets.data]);

  const error = targets.error ?? cats.error ?? catalog.error;
  if (error) return <ErrorState message={error} />;
  if (!targets.data || !cats.data || !catalog.data) return <PageSkeleton />;

  const target = targets.data.find((t) => t.id === targetId);
  const applies = (c: Category) => !target || c.kinds.includes(target.kind);
  const usable = cats.data.filter(applies);
  const chosen = usable.filter((c) => !selected || selected.includes(c.id)).map((c) => c.id); // null = everything
  const all = chosen.length === usable.length;
  const seeds = catalog.data.seeds.filter((s) => chosen.includes(s.category) && target && s.kinds.includes(target.kind)).length;
  const tests = strategy === "seeds" ? seeds : budget;

  const toggle = (id: string, on: boolean) => setSelected(on ? [...chosen, id] : chosen.filter((x) => x !== id));

  async function start() {
    setBusy(true);
    try {
      const c = await api<Campaign>("/api/campaigns", {
        method: "POST",
        body: JSON.stringify({
          target_id: targetId, categories: all ? cats.data!.map((c) => c.id) : chosen,
          budget: Math.max(5, tests), strategy, timeout_s: timeout, retries, shield,
        }),
      });
      router.push(`/scans/${c.id}`);
    } catch (e) {
      toast.error((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <div className="grid items-start gap-4 xl:grid-cols-[1fr_20rem]">
      <div className="space-y-4">
        <Panel title="Application">
          <div className="grid gap-4 md:grid-cols-[1fr_1.4fr]">
            <div className="space-y-1.5">
              <Label htmlFor="target">Target</Label>
              <NativeSelect id="target" className="w-full" value={targetId} onChange={(e) => setTargetId(e.target.value)}>
                {targets.data.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </NativeSelect>
            </div>
            {target && (
              <dl className="grid grid-cols-[auto_1fr] items-baseline gap-x-4 gap-y-1.5 rounded-md border bg-background px-4 py-3 text-xs">
                <dt className="text-muted-foreground">Endpoint</dt><dd className="truncate font-mono">{target.url}</dd>
                <dt className="text-muted-foreground">Model</dt><dd className="truncate font-mono">{target.model || (target.is_demo ? "demo sandbox" : "set by the application")}</dd>
                <dt className="text-muted-foreground">Version</dt><dd className="font-mono">{target.version}</dd>
              </dl>
            )}
          </div>
        </Panel>

        <Panel title="Attack categories" description="OWASP Top 10 for LLM applications. The label shows the worst severity a finding can have."
          action={<Button size="sm" variant="outline" onClick={() => setSelected(all ? [] : null)}>{all ? "Clear all" : "Select all"}</Button>}>
          <div className="grid gap-2.5 md:grid-cols-2">
            {cats.data.map((c) => {
              const { icon: Icon, covers, worst } = CATEGORY_INFO[c.id];
              const ok = applies(c);
              return (
                <label key={c.id} className={cn("flex gap-3 rounded-md border border-input bg-background/40 p-3.5 transition-colors", ok ? "cursor-pointer hover:border-muted-foreground/50 has-data-[state=checked]:border-brand/70 has-data-[state=checked]:bg-brand/[0.07]" : "opacity-50")}>
                  <Checkbox className="mt-0.5" disabled={!ok} checked={ok && chosen.includes(c.id)} onCheckedChange={(v) => toggle(c.id, v === true)} />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-start justify-between gap-2">
                      <span className="flex items-center gap-2 text-sm font-medium"><Icon className="size-4 shrink-0 text-muted-foreground" /> {c.name}</span>
                      <SeverityBadge value={worst} className="mt-0.5" />
                    </span>
                    <span className="mt-1.5 block text-xs text-muted-foreground">{ok ? c.scope : `Only for ${c.kinds.map((k) => (k === "rag" ? "RAG" : k)).join(" and ")} applications.`}</span>
                    <span className="mt-2 block text-xs text-muted-foreground"><span className="font-mono">{c.id}</span> · {covers.join(", ")}</span>
                  </span>
                </label>
              );
            })}
          </div>
        </Panel>

        <Panel title="Testing strategy">
          <div role="radiogroup" aria-label="Testing strategy" className="grid gap-2.5 md:grid-cols-2">
            {STRATEGY.map(({ id, icon: Icon, name, text }) => (
              <Option key={id} on={strategy === id} onClick={() => setStrategy(id)}>
                <span className="flex items-center gap-2 text-sm font-medium"><Icon className="size-4 text-brand-ink" /> {name}</span>
                <span className="mt-1.5 block text-xs text-muted-foreground">{text}</span>
              </Option>
            ))}
          </div>
        </Panel>

        {strategy === "adaptive" && (
          <Panel title="Intensity">
            <div role="radiogroup" aria-label="Intensity" className="grid gap-2.5 sm:grid-cols-3">
              {INTENSITY.map((i) => (
                <Option key={i.name} on={budget === i.budget} onClick={() => setBudget(i.budget)}>
                  <span className="flex items-baseline justify-between text-sm font-medium">{i.name}<span className="font-mono text-xs text-muted-foreground">{i.budget} tests</span></span>
                  <span className="mt-1 block text-xs text-muted-foreground">{i.text}</span>
                </Option>
              ))}
            </div>
            <div className="mt-5 flex items-center gap-4">
              <Label id="cases" className="whitespace-nowrap">Test cases</Label>
              <Slider aria-labelledby="cases" min={5} max={300} step={5} value={[budget]} onValueChange={([v]) => setBudget(v)} />
              <span className="w-8 text-right font-mono text-sm">{budget}</span>
            </div>
          </Panel>
        )}

        <Panel title="Protection">
          <label className="flex cursor-pointer gap-3">
            <Checkbox className="mt-0.5" checked={shield} onCheckedChange={(v) => setShield(v === true)} />
            <span>
              <span className="text-sm font-medium">Scan through Shield</span>
              <span className="mt-0.5 block text-xs text-muted-foreground">Attacks go through the firewall first, in blocking mode. Compare the score with a scan without Shield. Vulnerabilities keep the status of the application alone.</span>
            </span>
          </label>
        </Panel>

        <Panel title="Connection limits">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="timeout">Timeout per attack</Label>
              <NativeSelect id="timeout" className="w-full" value={timeout} onChange={(e) => setTimeoutS(Number(e.target.value))}>
                {[15, 30, 60, 120, 180].map((s) => <option key={s} value={s}>{s} seconds</option>)}
              </NativeSelect>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="retries">Retries</Label>
              <NativeSelect id="retries" className="w-full" value={retries} onChange={(e) => setRetries(Number(e.target.value))}>
                {[0, 1, 2, 3].map((n) => <option key={n} value={n}>{n === 0 ? "None" : n}</option>)}
              </NativeSelect>
              <p className="text-xs text-muted-foreground">Network errors, 429 and 5xx only. A retry can repeat an agent&apos;s action.</p>
            </div>
          </div>
        </Panel>
      </div>

      <aside className="rounded-lg border bg-card p-5 xl:sticky xl:top-20">
        <h2 className="text-sm font-medium">Scan summary</h2>
        <div className="mt-4 text-4xl font-semibold tracking-tight">{tests}</div>
        <div className="text-sm text-muted-foreground">{tests === 1 ? "attack" : "attacks"} at most</div>
        <dl className="mt-5 space-y-2.5 border-t pt-4 text-sm">
          <Row label="Application">{target?.name ?? "–"}</Row>
          <Row label="Categories">{chosen.length} of {usable.length}</Row>
          <Row label="Strategy">{strategy === "seeds" ? "Baseline" : "Adaptive"}</Row>
          <Row label="Shield">{shield ? "On" : "Off"}</Row>
          <Row label="Timeout">{timeout} s, {retries ? plural(retries, "retry", "retries") : "no retry"}</Row>
        </dl>
        {strategy === "adaptive" && chosen.length > 0 && budget < seeds && (
          <p className="mt-4 rounded-md border border-medium/40 bg-medium/5 p-3 text-xs">These categories have {seeds} known attacks. With {budget} tests, some will not run.</p>
        )}
        <Button size="lg" className="mt-5 w-full" disabled={!target || !chosen.length || busy} onClick={start}><Play /> {busy ? "Starting…" : "Start scan"}</Button>
        <p className="mt-3 text-xs text-muted-foreground">Test only applications that you own or are authorised to attack.</p>
      </aside>
    </div>
  );
}

function Option({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" role="radio" aria-checked={on} onClick={onClick}
      className={cn("rounded-md border p-3.5 text-left outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring/50", on ? "border-brand bg-brand/10" : "border-input bg-background/40 hover:border-muted-foreground/50")}>
      {children}
    </button>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return <div className="flex justify-between gap-4"><dt className="text-muted-foreground">{label}</dt><dd className="truncate text-right">{children}</dd></div>;
}

export default function Page() {
  return (
    <>
      <PageHeader title="Configure a scan" description="Choose what to attack and how hard." />
      <Suspense><NewScan /></Suspense>
    </>
  );
}
