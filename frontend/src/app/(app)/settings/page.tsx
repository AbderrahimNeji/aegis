"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { PageHeader, Panel } from "@/components/page-header";
import { useSession } from "@/components/session";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { api, type Role } from "@/lib/api";

interface Member { user_id: string; email: string; name: string; role: Role }

const ROLE_HELP: Record<Role, string> = {
  admin: "Everything, including members and roles",
  engineer: "Add applications and run scans",
  viewer: "Read applications, scans and reports",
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
      toast.success("Member added");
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

  return (
    <>
      <PageHeader title="Settings" description={<>Workspace <span className="text-foreground">{membership.org_name}</span>. Your role is {membership.role}.</>} />
      <div className="grid items-start gap-4 lg:grid-cols-3">
        <Panel title={`Members (${members.length})`} className="lg:col-span-2" flush>
          <ul className="divide-y">
            {members.map((m) => (
              <li key={m.user_id} className="flex items-center justify-between gap-4 px-5 py-3 text-sm">
                <div className="min-w-0">
                  <div className="truncate font-medium">{m.name} {m.user_id === user.id && <span className="font-normal text-muted-foreground">(you)</span>}</div>
                  <div className="truncate text-xs text-muted-foreground">{m.email}</div>
                </div>
                <div className="flex items-center gap-3">
                  <span className="text-xs capitalize text-muted-foreground">{m.role}</span>
                  {isAdmin && m.user_id !== user.id && <Button size="sm" variant="ghost" onClick={() => remove(m)}>Remove</Button>}
                </div>
              </li>
            ))}
          </ul>
        </Panel>
        <div className="space-y-4">
          <Panel title="Add a member" description="The person needs an Aegis account.">
            {isAdmin ? (
              <form onSubmit={invite} className="space-y-3">
                <div className="space-y-1.5"><Label htmlFor="email">Email</Label><Input id="email" name="email" type="email" required className="bg-background" /></div>
                <div className="space-y-1.5"><Label htmlFor="role">Role</Label>
                  <NativeSelect id="role" name="role" defaultValue="engineer" className="w-full">
                    {(Object.keys(ROLE_HELP) as Role[]).map((r) => <option key={r} value={r}>{r[0].toUpperCase() + r.slice(1)}</option>)}
                  </NativeSelect></div>
                <Button type="submit" className="w-full">Add member</Button>
              </form>
            ) : <p className="text-sm text-muted-foreground">Only admins can manage members.</p>}
          </Panel>
          <Panel title="Roles">
            <dl className="space-y-3 text-sm">
              {(Object.keys(ROLE_HELP) as Role[]).map((r) => <div key={r}><dt className="font-medium capitalize">{r}</dt><dd className="text-xs text-muted-foreground">{ROLE_HELP[r]}</dd></div>)}
            </dl>
          </Panel>
        </div>
      </div>
    </>
  );
}
