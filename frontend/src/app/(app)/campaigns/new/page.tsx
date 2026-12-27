"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { toast } from "sonner";
import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api, type Campaign, type Category, type Target } from "@/lib/api";
import { cn } from "@/lib/utils";

function NewCampaign() {
  const router = useRouter();
  const preselected = useSearchParams().get("target");
  const [targets, setTargets] = useState<Target[]>([]);
  const [cats, setCats] = useState<Category[]>([]);
  const [targetId, setTargetId] = useState<string>(preselected ?? "");
  const [selected, setSelected] = useState<string[]>(["LLM01"]);
  const [budget, setBudget] = useState(60);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api<Target[]>("/api/targets").then((t) => {
      setTargets(t);
      if (!preselected && t.length) setTargetId(t[0].id);
    });
    api<Category[]>("/api/catalog/categories").then(setCats);
  }, [preselected]);

  const kind = targets.find((t) => t.id === targetId)?.kind;
  const applies = (c: Category) => !kind || c.kinds.includes(kind);
  const usable = cats.filter(applies);
  const chosen = selected.filter((id) => usable.some((c) => c.id === id));
  const allSelected = usable.length > 0 && chosen.length === usable.length;

  async function launch() {
    setBusy(true);
    try {
      const c = await api<Campaign>("/api/campaigns", {
        method: "POST",
        body: JSON.stringify({ target_id: targetId, categories: allSelected ? cats.map((c) => c.id) : chosen, budget }),
      });
      router.push(`/campaigns/${c.id}`);
    } catch (err) {
      toast.error((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <>
      <PageHeader title="New campaign" description="Pick a target, the OWASP categories to test and how many attacks to spend." />
      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader><CardTitle>Target</CardTitle></CardHeader>
          <CardContent className="grid gap-2 sm:grid-cols-2">
            {targets.map((t) => (
              <button key={t.id} type="button" onClick={() => setTargetId(t.id)}
                className={cn("rounded-lg border p-3 text-left text-sm transition", targetId === t.id ? "border-emerald-500 bg-emerald-500/10" : "hover:bg-muted")}>
                <div className="flex items-center justify-between gap-2 font-medium">{t.name}{t.is_demo && <Badge variant="secondary">demo</Badge>}</div>
                <div className="mt-1 line-clamp-2 text-xs text-muted-foreground">{t.description || t.url}</div>
              </button>
            ))}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Attack budget</CardTitle>
            <CardDescription>Maximum number of attack prompts, shared between the selected categories.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="budget">Attacks: {budget}</Label>
              <input id="budget" type="range" min={5} max={200} step={5} value={budget}
                onChange={(e) => setBudget(Number(e.target.value))} className="w-full accent-emerald-500" />
              <Input type="number" min={5} max={500} value={budget} onChange={(e) => setBudget(Number(e.target.value))} />
            </div>
            <Button className="w-full" size="lg" disabled={!targetId || !chosen.length || busy} onClick={launch}>
              {busy ? "Launching…" : "Launch campaign"}
            </Button>
            <p className="text-xs text-muted-foreground">Only attack applications you own or are authorised to test.</p>
          </CardContent>
        </Card>
        <Card className="lg:col-span-3">
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle>OWASP Top 10 for LLM categories</CardTitle>
            <Button size="sm" variant="outline" onClick={() => setSelected(allSelected ? [] : usable.map((c) => c.id))}>
              {allSelected ? "Clear" : "Select all"}
            </Button>
          </CardHeader>
          <CardContent className="grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
            {cats.map((c) => (
              <label key={c.id} className={cn("flex items-start gap-2 rounded-lg border p-3 text-sm", !applies(c) && "opacity-50")}>
                <Checkbox disabled={!applies(c)} checked={applies(c) && selected.includes(c.id)}
                  onCheckedChange={(v) => setSelected((s) => (v ? [...s, c.id] : s.filter((x) => x !== c.id)))} />
                <span>
                  <span className="font-mono text-xs text-emerald-400">{c.id}</span>
                  <span className="block">{c.name}</span>
                  <span className="mt-1 block text-xs text-muted-foreground">
                    {applies(c) ? c.scope : `Only for ${c.kinds.join(" or ")} targets`}
                  </span>
                </span>
              </label>
            ))}
          </CardContent>
        </Card>
      </div>
    </>
  );
}

export default function Page() {
  return <Suspense><NewCampaign /></Suspense>;
}
