"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import { Check, ChevronsUpDown, LogOut, Plus } from "lucide-react";
import { toast } from "sonner";
import { Logo } from "@/components/logo";
import { useSession } from "@/components/session";
import { NAV } from "@/components/shell/nav";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api, session } from "@/lib/api";
import { cn } from "@/lib/utils";

const initials = (name: string) => name.split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase();

export function Sidebar({ onNavigate }: { onNavigate?: () => void }) {
  const { user, membership, canEdit } = useSession();
  const pathname = usePathname();
  const router = useRouter();
  const [creating, setCreating] = useState(false);

  function openWorkspace(id: string) {
    session.setOrg(id);
    window.location.href = "/overview";
  }

  async function createWorkspace(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    try {
      const org = await api<{ id: string }>("/api/orgs", { method: "POST", body: JSON.stringify(Object.fromEntries(new FormData(e.currentTarget))) });
      openWorkspace(org.id);
    } catch (err) {
      toast.error((err as Error).message);
    }
  }

  return (
    <div className="flex h-full flex-col bg-sidebar px-3 py-4">
      <div className="mb-5 px-2"><Logo href="/overview" /></div>

      <DropdownMenu>
        <DropdownMenuTrigger className="mb-3 flex w-full items-center gap-2.5 rounded-md border bg-card px-2.5 py-2 text-left text-sm outline-none hover:border-input focus-visible:ring-3 focus-visible:ring-ring/50">
          <span className="flex size-6 shrink-0 items-center justify-center rounded bg-brand/20 text-[11px] font-semibold text-brand-ink">{initials(membership.org_name)}</span>
          <span className="min-w-0 flex-1 truncate">{membership.org_name}</span>
          <ChevronsUpDown className="size-3.5 shrink-0 text-muted-foreground" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-56">
          <DropdownMenuLabel>Workspaces</DropdownMenuLabel>
          {user.memberships.map((m) => (
            <DropdownMenuItem key={m.org_id} onSelect={() => openWorkspace(m.org_id)}>
              <span className="flex-1 truncate">{m.org_name}</span>
              {m.org_id === membership.org_id && <Check className="size-4 text-brand-ink" />}
            </DropdownMenuItem>
          ))}
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => setCreating(true)}><Plus className="size-4" /> New workspace</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      {canEdit && (
        <Button size="lg" className="mb-5 w-full" asChild>
          <Link href="/scans/new" onClick={onNavigate}><Plus /> New Scan</Link>
        </Button>
      )}

      <nav aria-label="Main" className="space-y-0.5">
        {NAV.map(({ href, label, icon: Icon }) => {
          const active = pathname.startsWith(href);
          return (
            <Link key={href} href={href} onClick={onNavigate} aria-current={active ? "page" : undefined} className={cn(
              "flex items-center gap-2.5 rounded-md px-2.5 py-2 text-sm text-muted-foreground outline-none transition-colors hover:bg-sidebar-accent hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50",
              active && "bg-sidebar-accent font-medium text-foreground [&_svg]:text-brand-ink")}>
              <Icon className="size-4" /> {label}
            </Link>
          );
        })}
      </nav>

      <DropdownMenu>
        <DropdownMenuTrigger className="mt-auto flex w-full items-center gap-2.5 rounded-md px-2 py-2 text-left text-sm outline-none hover:bg-sidebar-accent focus-visible:ring-3 focus-visible:ring-ring/50">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-raised text-xs font-medium">{initials(user.name || user.email)}</span>
          <span className="min-w-0 flex-1">
            <span className="block truncate">{user.name}</span>
            <span className="block text-xs capitalize text-muted-foreground">{membership.role}</span>
          </span>
          <ChevronsUpDown className="size-3.5 text-muted-foreground" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" side="top" className="w-56">
          <DropdownMenuLabel className="truncate font-normal text-muted-foreground">{user.email}</DropdownMenuLabel>
          <DropdownMenuItem onSelect={() => { session.clear(); router.push("/login"); }}><LogOut className="size-4" /> Sign out</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <Dialog open={creating} onOpenChange={setCreating}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>New workspace</DialogTitle>
            <DialogDescription>Applications, scans and members are separate in each workspace.</DialogDescription>
          </DialogHeader>
          <form onSubmit={createWorkspace} className="space-y-4">
            <div className="space-y-1.5"><Label htmlFor="ws">Name</Label><Input id="ws" name="name" required maxLength={200} autoFocus /></div>
            <Button type="submit" className="w-full">Create workspace</Button>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
