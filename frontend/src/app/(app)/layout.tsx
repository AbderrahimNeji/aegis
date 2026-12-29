"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { LogoMark } from "@/components/logo";
import { SessionContext, type SessionCtx } from "@/components/session";
import { Sidebar } from "@/components/shell/sidebar";
import { Topbar } from "@/components/shell/topbar";
import { api, session, type User } from "@/lib/api";

export default function AppLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const [ctx, setCtx] = useState<SessionCtx | null>(null);

  useEffect(() => {
    if (!session.token()) {
      router.replace("/login");
      return;
    }
    const load = () => api<User>("/api/auth/me");
    load().then(async (user) => {
      if (!user.memberships.length) { // left or removed from the last one
        await api("/api/orgs", { method: "POST", body: JSON.stringify({ name: `${user.name}'s workspace` }) });
        user = await load();
      }
      const m = user.memberships.find((x) => x.org_id === session.org()) ?? user.memberships[0];
      session.setOrg(m.org_id);
      setCtx({ user, membership: m, canEdit: m.role !== "viewer", isAdmin: m.role === "admin" });
    }).catch(() => router.replace("/login"));
  }, [router]);

  if (!ctx) {
    return (
      <div className="flex min-h-screen items-center justify-center" role="status" aria-label="Loading your workspace">
        <LogoMark className="size-10 animate-pulse" />
      </div>
    );
  }

  return (
    <SessionContext.Provider value={ctx}>
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-60 overflow-y-auto border-r lg:block"><Sidebar /></aside>
      <div className="lg:pl-60">
        <Topbar />
        <main className="mx-auto max-w-[1360px] px-4 py-8 md:px-8">{children}</main>
      </div>
    </SessionContext.Provider>
  );
}
