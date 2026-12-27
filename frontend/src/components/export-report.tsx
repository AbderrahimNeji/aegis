"use client";

import { useState } from "react";
import { Braces, Download, FileText, LoaderCircle } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { download } from "@/lib/api";

const FORMATS = [
  { id: "pdf", path: "report.pdf", icon: FileText, name: "PDF", text: "To share. Score, categories, fixes and the evidence of the 15 most severe findings." },
  { id: "json", path: "report", icon: Braces, name: "JSON", text: "For tools and archives. The full report, with every finding." },
] as const;

export function ExportReport({ id, name, variant = "outline" }: { id: string; name: string; variant?: "outline" | "ghost" }) {
  const [busy, setBusy] = useState<string | null>(null);

  async function save(f: (typeof FORMATS)[number]) {
    setBusy(f.id);
    try {
      await download(`/api/campaigns/${id}/${f.path}`, `aegis-report-${id.slice(0, 8)}.${f.id}`);
    } catch (e) {
      toast.error(`Export failed: ${(e as Error).message}`);
    }
    setBusy(null);
  }

  return (
    <Dialog>
      <DialogTrigger asChild><Button variant={variant}><Download /> Export</Button></DialogTrigger>
      <DialogContent className="p-5 sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Export report</DialogTitle>
          <DialogDescription>{name}. Reports quote leaked secrets as evidence: share them with care.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-2">
          {FORMATS.map((f) => (
            <button key={f.id} type="button" disabled={!!busy} onClick={() => save(f)}
              className="flex items-center gap-4 rounded-md border border-input p-4 text-left outline-none transition-colors hover:border-brand hover:bg-brand/10 focus-visible:ring-3 focus-visible:ring-ring/50">
              <f.icon className="size-6 shrink-0 text-brand-ink" />
              <span className="flex-1"><span className="block font-medium">{f.name}</span><span className="block text-xs text-muted-foreground">{f.text}</span></span>
              {busy === f.id ? <LoaderCircle className="size-4 animate-spin" /> : <Download className="size-4 text-muted-foreground" />}
            </button>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
