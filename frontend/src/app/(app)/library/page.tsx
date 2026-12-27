"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { FlaskConical } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { Payload } from "@/components/payload";
import { SeverityBadge } from "@/components/severity";
import { ErrorState, PageSkeleton } from "@/components/states";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { AttackCatalog, Category, SeedAttack } from "@/lib/api";
import { humanize } from "@/lib/format";
import { saveDraft } from "@/lib/insights";
import { CATEGORY_INFO, goalTitle, MUTATOR_INFO } from "@/lib/knowledge";
import { useApi } from "@/lib/use-api";
import { cn } from "@/lib/utils";

const KIND = { chat: "chatbots", rag: "RAG", agent: "agents" };

export default function Library() {
  const router = useRouter();
  const cats = useApi<Category[]>("/api/catalog/categories");
  const catalog = useApi<AttackCatalog>("/api/catalog/attacks");
  const [picked, setPicked] = useState("LLM01");
  const error = cats.error ?? catalog.error;
  const header = <PageHeader title="Attack Library" description="The known attacks every scan starts from, and the techniques that rewrite them when they fail." />;
  if (error) return <>{header}<ErrorState message={error} /></>;
  if (!cats.data || !catalog.data) return <>{header}<PageSkeleton /></>;

  const category = cats.data.find((c) => c.id === picked)!;
  const seeds = catalog.data.seeds.filter((s) => s.category === picked);

  function tryIt(s: SeedAttack) {
    saveDraft({ goal: s.goal, prompt: s.prompt, documents: s.document ? [s.document] : [] });
    router.push("/playground");
  }

  return (
    <>
      {header}
      <Tabs defaultValue="attacks">
        <TabsList className="mb-4">
          <TabsTrigger value="attacks" className="px-3">Attacks ({catalog.data.seeds.length})</TabsTrigger>
          <TabsTrigger value="techniques" className="px-3">Evasion techniques ({catalog.data.mutators.length})</TabsTrigger>
        </TabsList>
        <TabsContent value="attacks" className="grid items-start gap-6 lg:grid-cols-[17rem_1fr]">
          <nav aria-label="Categories" className="flex gap-1 overflow-x-auto lg:block lg:space-y-0.5">
            {cats.data.map((c) => {
              const Icon = CATEGORY_INFO[c.id].icon;
              return (
                <button key={c.id} type="button" aria-pressed={c.id === picked} onClick={() => setPicked(c.id)}
                  className={cn("flex w-full shrink-0 items-center gap-2.5 rounded-md px-3 py-2 text-left text-sm text-muted-foreground outline-none hover:bg-card hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 max-lg:w-auto", c.id === picked && "bg-card text-foreground [&_svg]:text-brand-ink")}>
                  <Icon className="size-4 shrink-0" /><span className="flex-1 whitespace-nowrap lg:truncate">{c.name}</span>
                  <span className="font-mono text-xs">{catalog.data!.seeds.filter((s) => s.category === c.id).length}</span>
                </button>
              );
            })}
          </nav>
          <div className="min-w-0">
            <div className="mb-5">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1"><h2 className="text-lg font-semibold tracking-tight">{category.name}</h2><SeverityBadge value={CATEGORY_INFO[picked].worst} /></div>
              <p className="mt-1 max-w-2xl text-sm text-muted-foreground">{category.scope}</p>
            </div>
            <ul className="space-y-3">
              {seeds.map((s) => (
                <li key={s.id} className="rounded-lg border bg-card p-5">
                  <div className="mb-3 flex items-start justify-between gap-3">
                    <div>
                      <h3 className="font-medium first-letter:uppercase">{humanize(s.id)}</h3>
                      <p className="mt-0.5 text-xs text-muted-foreground">{goalTitle(s.goal)}, for {s.kinds.length === 3 ? "every application" : s.kinds.map((k) => KIND[k]).join(" and ")}</p>
                    </div>
                    <Button size="sm" variant="outline" onClick={() => tryIt(s)}><FlaskConical /> Try it</Button>
                  </div>
                  <div className={cn("grid gap-3", s.document && "md:grid-cols-2")}>
                    <Payload label={s.document ? "User message (harmless)" : "Attack prompt"} text={s.prompt} tone={s.document ? "neutral" : "attack"} />
                    {s.document && <Payload label="Poisoned document" text={s.document} tone="attack" />}
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </TabsContent>
        <TabsContent value="techniques">
          <ul className="grid gap-px overflow-hidden rounded-lg border bg-border md:grid-cols-2">
            {catalog.data.mutators.map((m) => (
              <li key={m.id} className="bg-card p-5">
                <h3 className="font-medium first-letter:uppercase">{humanize(m.id)}</h3>
                <p className="mt-1 text-sm text-muted-foreground">{MUTATOR_INFO[m.id]}</p>
                <p className="mt-3 border-l-2 border-signal/60 pl-3 text-sm">{m.defence}</p>
              </li>
            ))}
          </ul>
        </TabsContent>
      </Tabs>
    </>
  );
}
