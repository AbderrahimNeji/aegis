"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Crosshair, LayoutDashboard, LogOut, Settings, Target as TargetIcon } from "lucide-react";
import { Logo } from "@/components/logo";
import { SessionContext, type SessionCtx } from "@/components/session";
import { Button } from "@/components/ui/button";
import { api, session, type User } from "@/lib/api";
import { cn } from "@/lib/utils";

const NAV = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { href: "/targets", label: "Targets", icon: TargetIcon },
  { href: "/campaigns", label: "Campaigns", icon: Crosshair },
  { href: "/settings", label: "Organization", icon: Settings },
];

export default function AppLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [ctx, setCtx] = useState<SessionCtx | null>(null);

  useEffect(() => {
    if (!session.token()) {
      router.replace("/login");
      return;
    }
    api<User>("/api/auth/me").then((user) => {
      const m = user.memberships.find((x) => x.org_id === session.org()) ?? user.memberships[0];
      session.setOrg(m.org_id);
      setCtx({ user, membership: m, canEdit: m.role !== "viewer", isAdmin: m.role === "admin" });
    }).catch(() => router.replace("/login"));
  }, [router]);

  if (!ctx) return <div className="p-10 text-center text-muted-foreground">Loading…</div>;

  function switchOrg(id: string) {
    session.setOrg(id);
    window.location.reload();
  }

  return (
    <SessionContext.Provider value={ctx}>
      <div className="flex min-h-screen">
        <aside className="sticky top-0 flex h-screen w-60 shrink-0 flex-col border-r bg-card/40 p-4">
          <div className="mb-6 px-2"><Logo href="/dashboard" /></div>
          {ctx.user.memberships.length > 1 ? (
            <select className="mb-4 rounded-md border bg-background px-2 py-1.5 text-sm" value={ctx.membership.org_id}
              onChange={(e) => switchOrg(e.target.value)}>
              {ctx.user.memberships.map((m) => <option key={m.org_id} value={m.org_id}>{m.org_name}</option>)}
            </select>
          ) : (
            <div className="mb-4 truncate px-2 text-xs text-muted-foreground">{ctx.membership.org_name}</div>
          )}
          <nav className="space-y-1">
            {NAV.map(({ href, label, icon: Icon }) => (
              <Link key={href} href={href} className={cn(
                "flex items-center gap-2 rounded-md px-2 py-1.5 text-sm text-muted-foreground hover:bg-muted hover:text-foreground",
                pathname.startsWith(href) && "bg-muted text-foreground")}>
                <Icon className="size-4" /> {label}
              </Link>
            ))}
          </nav>
          <div className="mt-auto space-y-2 border-t pt-4 text-sm">
            <div className="truncate px-2">{ctx.user.name}</div>
            <div className="px-2 text-xs capitalize text-muted-foreground">{ctx.membership.role}</div>
            <Button variant="ghost" size="sm" className="w-full justify-start" onClick={() => { session.clear(); router.push("/login"); }}>
              <LogOut className="size-4" /> Sign out
            </Button>
          </div>
        </aside>
        <main className="min-w-0 flex-1 p-8">{children}</main>
      </div>
    </SessionContext.Provider>
  );
}
