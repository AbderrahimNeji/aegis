"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { AppWindow, Bug, Plus, Radar, Search, type LucideIcon } from "lucide-react";
import { useSession } from "@/components/session";
import { NAV } from "@/components/shell/nav";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { api, type Campaign, type Target, type Vulnerability } from "@/lib/api";
import { goalTitle } from "@/lib/knowledge";
import { cn } from "@/lib/utils";

interface Item { label: string; hint: string; href: string; icon: LucideIcon }

export function CommandPalette({ open, onOpenChange }: { open: boolean; onOpenChange: (v: boolean) => void }) {
  const router = useRouter();
  const { canEdit } = useSession();
  const [query, setQuery] = useState("");
  const [cursor, setCursor] = useState(0);
  const [found, setFound] = useState<Item[]>([]);

  useEffect(() => {
    if (!open) return;
    setQuery("");
    setCursor(0);
    Promise.all([api<Target[]>("/api/targets"), api<Campaign[]>("/api/campaigns"), api<Vulnerability[]>("/api/vulnerabilities")])
      .then(([targets, scans, vulns]) => setFound([
        ...targets.map((t) => ({ label: t.name, hint: "Application", href: `/scans?target=${t.id}`, icon: AppWindow })),
        ...vulns.map((v) => ({ label: `${goalTitle(v.goal)} in ${v.target.name}`, hint: "Vulnerability", href: `/vulnerabilities?id=${v.id}`, icon: Bug })),
        ...scans.map((c) => ({ label: c.name, hint: "Scan", href: `/scans/${c.id}`, icon: Radar })),
      ]))
      .catch(() => setFound([]));
  }, [open]);

  const items = useMemo(() => {
    const pages: Item[] = [
      ...(canEdit ? [{ label: "New scan", hint: "Action", href: "/scans/new", icon: Plus }] : []),
      ...NAV.map((n) => ({ label: n.label, hint: "Page", href: n.href, icon: n.icon })),
    ];
    const q = query.trim().toLowerCase();
    return q ? [...pages, ...found].filter((i) => i.label.toLowerCase().includes(q)).slice(0, 9) : pages;
  }, [query, found, canEdit]);

  function go(item?: Item) {
    if (!item) return;
    onOpenChange(false);
    router.push(item.href);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent showCloseButton={false} aria-describedby={undefined} className="top-[22%] translate-y-0 gap-0 p-0 sm:max-w-lg">
        <DialogTitle className="sr-only">Search or jump to</DialogTitle>
        <div className="flex items-center gap-2.5 border-b px-4">
          <Search className="size-4 text-muted-foreground" />
          <input autoFocus value={query} aria-label="Search" placeholder="Search applications, scans, vulnerabilities"
            onChange={(e) => { setQuery(e.target.value); setCursor(0); }}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") { e.preventDefault(); setCursor((c) => Math.min(c + 1, items.length - 1)); }
              if (e.key === "ArrowUp") { e.preventDefault(); setCursor((c) => Math.max(c - 1, 0)); }
              if (e.key === "Enter") go(items[cursor]);
            }}
            className="h-12 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground" />
        </div>
        <ul className="max-h-80 overflow-y-auto p-1.5">
          {items.map((item, i) => (
            <li key={item.href + item.label}>
              <button type="button" onClick={() => go(item)} onMouseMove={() => setCursor(i)}
                className={cn("flex w-full items-center gap-3 rounded-md px-3 py-2 text-left text-sm", i === cursor && "bg-raised")}>
                <item.icon className="size-4 shrink-0 text-muted-foreground" />
                <span className="flex-1 truncate">{item.label}</span>
                <span className="text-xs text-muted-foreground">{item.hint}</span>
              </button>
            </li>
          ))}
          {items.length === 0 && <li className="px-3 py-8 text-center text-sm text-muted-foreground">Nothing matches “{query}”.</li>}
        </ul>
      </DialogContent>
    </Dialog>
  );
}
