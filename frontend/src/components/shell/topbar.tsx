"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { Menu, Search } from "lucide-react";
import { CommandPalette } from "@/components/shell/command-palette";
import { NAV } from "@/components/shell/nav";
import { Sidebar } from "@/components/shell/sidebar";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useApi } from "@/lib/use-api";

export function Topbar() {
  const pathname = usePathname();
  const [menu, setMenu] = useState(false);
  const [palette, setPalette] = useState(false);
  const { data: health } = useApi<{ llm_provider: string }>("/health");
  const section = NAV.find((n) => pathname.startsWith(n.href));
  const child = pathname.endsWith("/new") ? "New scan" : pathname.startsWith("/scans/") ? "Results" : null;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() === "k" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        setPalette((v) => !v);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b bg-background/90 px-4 backdrop-blur md:px-8">
      <Button variant="ghost" size="icon" className="lg:hidden" aria-label="Open menu" onClick={() => setMenu(true)}><Menu /></Button>
      <Sheet open={menu} onOpenChange={setMenu}>
        <SheetContent side="left" className="w-64 gap-0 p-0" showCloseButton={false} aria-describedby={undefined}>
          <SheetTitle className="sr-only">Menu</SheetTitle>
          <Sidebar onNavigate={() => setMenu(false)} />
        </SheetContent>
      </Sheet>

      <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-2 text-sm">
        {section && (child
          ? <><Link href={section.href} className="truncate text-muted-foreground hover:text-foreground">{section.label}</Link><span className="text-input">/</span><span>{child}</span></>
          : <span className="truncate">{section.label}</span>)}
      </nav>

      <div className="ml-auto flex items-center gap-3">
        {health && (
          <Tooltip>
            <TooltipTrigger asChild>
              <span tabIndex={0} className="hidden items-center gap-2 text-xs text-muted-foreground sm:flex">
                <span className="size-1.5 rounded-full bg-signal" /> {health.llm_provider === "mock" ? "Offline engine" : "LLM engine"}
              </span>
            </TooltipTrigger>
            <TooltipContent>
              {health.llm_provider === "mock"
                ? "No LLM is configured: the judge uses fixed rules and the demo bots are simulated."
                : `The judge and the demo bots use the "${health.llm_provider}" provider.`}
            </TooltipContent>
          </Tooltip>
        )}
        <button type="button" onClick={() => setPalette(true)} className="flex h-8 items-center gap-2 rounded-md border bg-card px-2.5 text-xs text-muted-foreground outline-none hover:border-input hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 md:w-56">
          <Search className="size-3.5" /> <span className="hidden flex-1 text-left md:inline">Search or jump to</span>
          <kbd className="hidden rounded border bg-background px-1.5 font-mono text-[10px] md:inline">⌘K</kbd>
        </button>
      </div>
      <CommandPalette open={palette} onOpenChange={setPalette} />
    </header>
  );
}
