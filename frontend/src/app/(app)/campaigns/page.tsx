"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { Plus } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { useSession } from "@/components/session";
import { StatusBadge } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api, type Campaign } from "@/lib/api";
import { scoreColor, timeAgo } from "@/lib/format";
import { cn } from "@/lib/utils";

function CampaignList() {
  const { canEdit } = useSession();
  const target = useSearchParams().get("target");
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);

  useEffect(() => {
    api<Campaign[]>(`/api/campaigns${target ? `?target_id=${target}` : ""}`).then(setCampaigns);
  }, [target]);

  return (
    <>
      <PageHeader title="Campaigns" description={target ? "History for one target: compare versions over time." : "Every attack campaign run in this organization."}>
        {target && <Button variant="ghost" asChild><Link href="/campaigns">Show all</Link></Button>}
        {canEdit && <Button asChild><Link href={`/campaigns/new${target ? `?target=${target}` : ""}`}><Plus className="size-4" /> New campaign</Link></Button>}
      </PageHeader>
      <Card>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Campaign</TableHead>
                <TableHead>Target version</TableHead>
                <TableHead>Attacks</TableHead>
                <TableHead>Successful</TableHead>
                <TableHead>Score</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Created</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {campaigns.map((c) => (
                <TableRow key={c.id}>
                  <TableCell><Link className="font-medium hover:underline" href={`/campaigns/${c.id}`}>{c.name}</Link></TableCell>
                  <TableCell className="font-mono text-xs">{c.target_version}</TableCell>
                  <TableCell className="tabular-nums">{c.summary.attempts ?? "–"} / {c.budget}</TableCell>
                  <TableCell className="tabular-nums">{c.summary.successes ?? "–"}</TableCell>
                  <TableCell className={cn("font-semibold tabular-nums", scoreColor(c.score))}>{c.score == null ? "–" : Math.round(c.score)}</TableCell>
                  <TableCell><StatusBadge value={c.status} /></TableCell>
                  <TableCell className="text-muted-foreground">{timeAgo(c.created_at)}</TableCell>
                </TableRow>
              ))}
              {campaigns.length === 0 && (
                <TableRow><TableCell colSpan={7} className="py-8 text-center text-muted-foreground">No campaigns yet.</TableCell></TableRow>
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </>
  );
}

export default function Page() {
  return <Suspense><CampaignList /></Suspense>;
}
