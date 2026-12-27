"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { Plus, Radar } from "lucide-react";
import { ScoreTrend } from "@/components/charts";
import { PageHeader, Panel } from "@/components/page-header";
import { ScanTable } from "@/components/scan-table";
import { useSession } from "@/components/session";
import { EmptyState, ErrorState, PageSkeleton } from "@/components/states";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/native-select";
import type { Campaign, Target } from "@/lib/api";
import { scoreTrend } from "@/lib/insights";
import { useApi } from "@/lib/use-api";

function Scans() {
  const { canEdit } = useSession();
  const router = useRouter();
  const target = useSearchParams().get("target") ?? "";
  const [status, setStatus] = useState("");
  const { data, error, reload } = useApi<Campaign[]>(`/api/campaigns${target ? `?target_id=${target}` : ""}`);
  const { data: targets } = useApi<Target[]>("/api/targets");
  const shown = data?.filter((c) => !status || c.status === status) ?? [];
  const trend = target && data ? scoreTrend(data) : [];
  const newScan = canEdit && <Button asChild><Link href={`/scans/new${target ? `?target=${target}` : ""}`}><Plus /> New scan</Link></Button>;

  return (
    <>
      <PageHeader title="Security scans" description="Each scan sends attacks to one application and scores what gets through.">{newScan}</PageHeader>
      <div className="mb-4 flex flex-wrap gap-2">
        <NativeSelect aria-label="Application" value={target} onChange={(e) => router.replace(e.target.value ? `/scans?target=${e.target.value}` : "/scans")} className="w-60">
          <option value="">All applications</option>
          {targets?.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
        </NativeSelect>
        <NativeSelect aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value)} className="w-40">
          <option value="">Any status</option>
          {[["completed", "Completed"], ["running", "Running"], ["cancelled", "Stopped"], ["failed", "Failed"]].map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </NativeSelect>
      </div>
      {error ? <ErrorState message={error} retry={reload} /> : !data ? <PageSkeleton /> : (
        <div className="space-y-4">
          {trend.length > 1 && <Panel title="Score of this application, scan after scan"><ScoreTrend points={trend} /></Panel>}
          <Panel flush>
            {shown.length ? <ScanTable scans={shown} />
              : <EmptyState icon={Radar} title={data.length ? "No scan with this status" : "No scan yet"} text={data.length ? "Choose another status to see the other scans." : "Pick an application and the attack categories to try."}>{!data.length && newScan}</EmptyState>}
          </Panel>
        </div>
      )}
    </>
  );
}

export default function Page() {
  return <Suspense><Scans /></Suspense>;
}
