import Link from "next/link";
import { ScoreBar } from "@/components/score";
import { OwaspStrip } from "@/components/signature";
import { StatusBadge } from "@/components/status-badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { Campaign } from "@/lib/api";
import { duration, timeAgo } from "@/lib/format";

export function ScanTable({ scans, compact = false }: { scans: Campaign[]; compact?: boolean }) {
  return (
    <Table>
      <TableHeader>
        <TableRow className="hover:bg-transparent [&>th]:text-xs [&>th]:font-normal [&>th]:text-muted-foreground">
          <TableHead className="pl-5">Scan</TableHead>
          <TableHead>Score</TableHead>
          <TableHead>OWASP 01 to 10</TableHead>
          <TableHead className="text-right">Got through</TableHead>
          {!compact && <TableHead>Version</TableHead>}
          {!compact && <TableHead className="text-right">Duration</TableHead>}
          <TableHead>Status</TableHead>
          <TableHead className="pr-5 text-right">Started</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {scans.map((c) => (
          <TableRow key={c.id} className="relative">
            <TableCell className="max-w-72 pl-5">
              <Link href={`/scans/${c.id}`} className="block truncate font-medium outline-none after:absolute after:inset-0 focus-visible:text-brand-ink">{c.target_name}</Link>
              <span className="block truncate text-xs text-muted-foreground first-letter:uppercase">{c.name.replace(`${c.target_name} · `, "")}</span>
            </TableCell>
            <TableCell><ScoreBar score={c.score} /></TableCell>
            <TableCell className="relative z-10 w-px"><OwaspStrip categories={c.summary.categories} /></TableCell>
            <TableCell className="text-right tabular-nums">
              {c.summary.attempts == null ? "–" : <>{c.summary.successes}<span className="text-muted-foreground"> / {c.summary.attempts}</span></>}
            </TableCell>
            {!compact && <TableCell className="font-mono text-xs text-muted-foreground">{c.target_version}</TableCell>}
            {!compact && <TableCell className="text-right tabular-nums text-muted-foreground">{duration(c.started_at, c.finished_at)}</TableCell>}
            <TableCell><StatusBadge value={c.status} /></TableCell>
            <TableCell className="pr-5 text-right text-xs text-muted-foreground">{timeAgo(c.created_at)}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
