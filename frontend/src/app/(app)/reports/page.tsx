"use client";

import Link from "next/link";
import { useState } from "react";
import { FileChartColumn, Radar } from "lucide-react";
import { ExportReport } from "@/components/export-report";
import { PageHeader, Panel } from "@/components/page-header";
import { ScoreGauge } from "@/components/score";
import { OwaspStrip } from "@/components/signature";
import { EmptyState, ErrorState, PageSkeleton } from "@/components/states";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/native-select";
import type { Campaign } from "@/lib/api";
import { dateTime, percent } from "@/lib/format";
import { useApi } from "@/lib/use-api";

export default function Reports() {
  const { data, error, reload } = useApi<Campaign[]>("/api/campaigns");
  const [target, setTarget] = useState("");
  const reports = data?.filter((c) => c.finished_at && c.score != null) ?? [];
  const targets = [...new Map(reports.map((c) => [c.target_id, c.target_name]))];
  const shown = reports.filter((c) => !target || c.target_id === target);
  return (
    <>
      <PageHeader title="Reports" description="One report per finished scan, ready to export.">
        {targets.length > 1 && (
          <NativeSelect aria-label="Application" value={target} onChange={(e) => setTarget(e.target.value)} className="w-60">
            <option value="">All applications</option>{targets.map(([id, n]) => <option key={id} value={id}>{n}</option>)}
          </NativeSelect>
        )}
      </PageHeader>
      {error && <ErrorState message={error} retry={reload} />}
      {!error && !data && <PageSkeleton />}
      {data && reports.length === 0 && (
        <Panel><EmptyState icon={FileChartColumn} title="No report yet" text="A report is created when a scan finishes."><Button asChild><Link href="/scans/new"><Radar /> New scan</Link></Button></EmptyState></Panel>
      )}
      <ul className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        {shown.map((c) => (
          <li key={c.id} className="flex min-w-0 flex-col rounded-lg border bg-card">
            <div className="flex items-center gap-5 p-5">
              <ScoreGauge score={c.score} size={104} caption={`grade ${c.summary.grade}`} />
              <div className="min-w-0 flex-1">
                <h2 className="truncate font-medium">{c.target_name}</h2>
                <p className="mt-0.5 truncate text-xs text-muted-foreground"><span className="font-mono">{c.target_version}</span>, {dateTime(c.finished_at!)}</p>
                <p className="mt-3 text-sm">{c.summary.successes} of {c.summary.attempts} attacks got through <span className="text-muted-foreground">({percent(c.summary.successes!, c.summary.attempts!)})</span></p>
              </div>
            </div>
            <div className="mt-auto flex flex-wrap items-center gap-2 border-t px-5 py-3">
              <OwaspStrip categories={c.summary.categories} />
              <span className="ml-auto flex gap-1"><Button variant="ghost" asChild><Link href={`/scans/${c.id}`}>Open</Link></Button><ExportReport id={c.id} name={c.name} /></span>
            </div>
          </li>
        ))}
      </ul>
    </>
  );
}
