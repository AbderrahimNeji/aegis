"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { PageHeader } from "@/components/page-header";
import { useSession } from "@/components/session";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { api, session, type Role } from "@/lib/api";

interface Member { user_id: string; email: string; name: string; role: Role }

const ROLE_HELP: Record<Role, string> = {
  admin: "Everything, including members and roles",
  engineer: "Create targets and run campaigns",
  viewer: "Read-only access to targets and reports",
};

export default function SettingsPage() {
  const { membership, isAdmin, user } = useSession();
  const [members, setMembers] = useState<Member[]>([]);
  const load = () => api<Member[]>("/api/orgs/current/members").then(setMembers);
  useEffect(() => { load(); }, []);

  async function invite(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.currentTarget));
    try {
      await api("/api/orgs/current/members", { method: "POST", body: JSON.stringify(f) });
      toast.success("Member saved");
      (e.target as HTMLFormElement).reset();
      load();
    } catch (err) {
      toast.error((err as Error).message);
    }
  }

  async function remove(m: Member) {
    try {
      await api(`/api/orgs/current/members/${m.user_id}`, { method: "DELETE" });
      load();
    } catch (err) {
      toast.error((err as Error).message);
    }
  }

  async function newOrg() {
    const name = prompt("Organization name");
    if (!name) return;
    const org = await api<{ id: string }>("/api/orgs", { method: "POST", body: JSON.stringify({ name }) });
    session.setOrg(org.id);
    window.location.href = "/dashboard";
  }

  return (
    <>
      <PageHeader title={membership.org_name} description={`Your role: ${membership.role}`}>
        <Button variant="outline" onClick={newOrg}>New organization</Button>
      </PageHeader>
      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader><CardTitle>Members</CardTitle></CardHeader>
          <CardContent>
            <ul className="divide-y">
              {members.map((m) => (
                <li key={m.user_id} className="flex items-center justify-between py-3 text-sm">
                  <div>
                    <div className="font-medium">{m.name} {m.user_id === user.id && <span className="text-muted-foreground">(you)</span>}</div>
                    <div className="text-muted-foreground">{m.email}</div>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge variant="outline" className="capitalize">{m.role}</Badge>
                    {isAdmin && m.user_id !== user.id && <Button size="sm" variant="ghost" onClick={() => remove(m)}>Remove</Button>}
                  </div>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Roles</CardTitle>
            <CardDescription>Add an existing Aegis user to this organization.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <ul className="space-y-2 text-sm">
              {(Object.keys(ROLE_HELP) as Role[]).map((r) => (
                <li key={r}><span className="font-medium capitalize">{r}</span> <span className="text-muted-foreground">· {ROLE_HELP[r]}</span></li>
              ))}
            </ul>
            {isAdmin ? (
              <form onSubmit={invite} className="space-y-2">
                <Input name="email" type="email" placeholder="teammate@company.com" required />
                <select name="role" className="h-9 w-full rounded-md border bg-transparent px-3 text-sm" defaultValue="engineer">
                  {Object.keys(ROLE_HELP).map((r) => <option key={r} value={r} className="bg-background">{r}</option>)}
                </select>
                <Button type="submit" className="w-full">Add member</Button>
              </form>
            ) : (
              <p className="text-sm text-muted-foreground">Only admins can manage members.</p>
            )}
          </CardContent>
        </Card>
      </div>
    </>
  );
}
