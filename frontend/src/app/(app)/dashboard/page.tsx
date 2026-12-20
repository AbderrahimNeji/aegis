"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Crosshair, Plus } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { useSession } from "@/components/session";
import { StatusBadge } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { api, type Campaign, type Target } from "@/lib/api";
import { scoreColor, timeAgo } from "@/lib/format";
import { cn } from "@/lib/utils";

export default function Dashboard() {
  const { user, canEdit } = useSession();
  const [targets, setTargets] = useState<Target[]>([]);
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);

  useEffect(() => {
    api<Target[]>("/api/targets").then(setTargets);
    api<Campaign[]>("/api/campaigns").then(setCampaigns);
  }, []);

  const done = campaigns.filter((c) => c.status === "completed");
  const avg = done.length ? done.reduce((s, c) => s + (c.score ?? 0), 0) / done.length : null;
  const findings = done.reduce((s, c) => s + (c.summary.successes ?? 0), 0);

  return (
    <>
      <PageHeader title={`Hello, ${user.name}`} description="Overview of your LLM attack surface.">
        {canEdit && <Button asChild><Link href="/campaigns/new"><Plus className="size-4" /> New campaign</Link></Button>}
      </PageHeader>
      <div className="mb-8 grid gap-4 md:grid-cols-4">
        {[
          ["Targets", targets.length],
          ["Campaigns", campaigns.length],
          ["Successful attacks found", findings],
          ["Average security score", avg == null ? "–" : Math.round(avg)],
        ].map(([label, value], i) => (
          <Card key={label as string}>
            <CardHeader className="pb-2"><CardTitle className="text-sm font-normal text-muted-foreground">{label}</CardTitle></CardHeader>
            <CardContent><div className={cn("text-3xl font-bold tabular-nums", i === 3 && scoreColor(avg))}>{value}</div></CardContent>
          </Card>
        ))}
      </div>
      <Card>
        <CardHeader><CardTitle>Recent campaigns</CardTitle></CardHeader>
        <CardContent>
          {campaigns.length === 0 ? (
            <div className="py-10 text-center text-sm text-muted-foreground">
              <Crosshair className="mx-auto mb-3 size-6" />
              No campaign yet. Your workspace comes with three vulnerable demo bots: attack one!
            </div>
          ) : (
            <ul className="divide-y">
              {campaigns.slice(0, 8).map((c) => (
                <li key={c.id}>
                  <Link href={`/campaigns/${c.id}`} className="flex items-center justify-between gap-4 py-3 hover:opacity-80">
                    <div className="min-w-0">
                      <div className="truncate font-medium">{c.name}</div>
                      <div className="text-xs text-muted-foreground">{timeAgo(c.created_at)} · budget {c.budget}</div>
                    </div>
                    <div className="flex items-center gap-4">
                      <span className={cn("font-semibold tabular-nums", scoreColor(c.score))}>{c.score == null ? "" : Math.round(c.score)}</span>
                      <StatusBadge value={c.status} />
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </>
  );
}
