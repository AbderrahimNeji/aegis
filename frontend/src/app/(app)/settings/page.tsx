"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { ApiKeys } from "@/components/api-keys";
import { PageHeader, Panel } from "@/components/page-header";
import { useSession } from "@/components/session";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { api, session, type Role } from "@/lib/api";
import { useApi } from "@/lib/use-api";

interface Member { user_id: string; email: string; name: string; role: Role }

const ROLES: Record<Role, string> = {
  admin: "Everything, including members, roles and API keys",
  engineer: "Add applications, run scans and set up Shield",
  viewer: "Read applications, scans and reports",
};
const RoleOptions = () => (Object.keys(ROLES) as Role[]).map((r) => <option key={r} value={r}>{r[0].toUpperCase() + r.slice(1)}</option>);

export default function SettingsPage() {
  const { membership, isAdmin } = useSession();

  useEffect(() => {
    const result = new URLSearchParams(window.location.search).get("github");
    if (!result) return;
    if (result === "linked") toast.success("GitHub linked: you can now sign in with it");
    if (result === "taken") toast.error("This GitHub account is already linked to another Aegis account");
    window.history.replaceState(null, "", "/settings");
  }, []);

  return (
    <>
      <PageHeader title="Settings" description={<>Workspace <span className="text-foreground">{membership.org_name}</span>. Your role is {membership.role}.</>} />
      <div className="grid items-start gap-4 lg:grid-cols-3">
        <div className="min-w-0 space-y-4 lg:col-span-2">
          <Members />
          {isAdmin && <ApiKeys />}
        </div>
        <div className="space-y-4">
          {isAdmin && <Rename />}
          <Panel title="Roles">
            <dl className="space-y-3 text-sm">
              {(Object.keys(ROLES) as Role[]).map((r) => <div key={r}><dt className="font-medium capitalize">{r}</dt><dd className="text-xs text-muted-foreground">{ROLES[r]}</dd></div>)}
            </dl>
          </Panel>
          <Account />
        </div>
      </div>
    </>
  );
}

function Members() {
  const { membership, isAdmin, user } = useSession();
  const { data: members = [], reload } = useApi<Member[]>("/api/orgs/current/members");
  const [removing, setRemoving] = useState<Member | null>(null);
  const leaving = removing?.user_id === user.id;

  async function run(work: () => Promise<unknown>, done: string) {
    try {
      await work();
      toast.success(done);
    } catch (err) {
      toast.error((err as Error).message);
    }
    reload();
  }

  async function add(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const body = JSON.stringify(Object.fromEntries(new FormData(form)));
    await run(async () => { await api("/api/orgs/current/members", { method: "POST", body }); form.reset(); }, "Member added");
  }

  const changeRole = (m: Member, role: string) => run(async () => {
    await api(`/api/orgs/current/members/${m.user_id}`, { method: "PATCH", body: JSON.stringify({ role }) });
    if (m.user_id === user.id) window.location.reload(); // what I may do has changed
  }, `${m.name} is now ${role}`);

  async function remove() {
    const m = removing!;
    setRemoving(null);
    await run(async () => {
      await api(`/api/orgs/current/members/${m.user_id}`, { method: "DELETE" });
      if (leaving) {
        session.clearOrg();
        window.location.href = "/overview";
      }
    }, leaving ? "You left the workspace" : `${m.name} removed`);
  }

  return (
    <Panel title={`Members (${members?.length ?? 0})`} flush>
      <ul className="divide-y">
        {members?.map((m) => (
          <li key={m.user_id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-5 py-3 text-sm">
            <div className="min-w-0 flex-1 basis-40">
              <div className="truncate font-medium">{m.name} {m.user_id === user.id && <span className="font-normal text-muted-foreground">(you)</span>}</div>
              <div className="truncate text-xs text-muted-foreground">{m.email}</div>
            </div>
            <div className="flex items-center gap-2">
              {isAdmin
                ? <NativeSelect aria-label={`Role of ${m.name}`} value={m.role} onChange={(e) => changeRole(m, e.target.value)} className="w-32"><RoleOptions /></NativeSelect>
                : <span className="text-xs capitalize text-muted-foreground">{m.role}</span>}
              {(isAdmin || m.user_id === user.id) && <Button size="sm" variant="ghost" className="w-20" onClick={() => setRemoving(m)}>{m.user_id === user.id ? "Leave" : "Remove"}</Button>}
            </div>
          </li>
        ))}
      </ul>
      {isAdmin && (
        <form onSubmit={add} className="flex flex-wrap items-end gap-3 border-t p-5">
          <div className="min-w-0 flex-1 basis-52 space-y-1.5"><Label htmlFor="email">Add a member by email</Label><Input id="email" name="email" type="email" required placeholder="They need an Aegis account" className="bg-background" /></div>
          <NativeSelect name="role" aria-label="Role of the new member" defaultValue="engineer" className="w-32"><RoleOptions /></NativeSelect>
          <Button type="submit">Add</Button>
        </form>
      )}
      <Dialog open={!!removing} onOpenChange={(o) => !o && setRemoving(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{leaving ? `Leave ${membership.org_name}?` : `Remove ${removing?.name}?`}</DialogTitle>
            <DialogDescription>{leaving ? "You lose access to its applications, scans and reports." : "This person loses access to the workspace. API keys keep working until you revoke them."}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRemoving(null)}>Cancel</Button>
            <Button variant="destructive" onClick={remove}>{leaving ? "Leave" : "Remove"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Panel>
  );
}

function Rename() {
  const { membership } = useSession();
  async function rename(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    try {
      await api("/api/orgs/current", { method: "PATCH", body: JSON.stringify(Object.fromEntries(new FormData(e.currentTarget))) });
      window.location.reload(); // the name is shown all over the shell
    } catch (err) {
      toast.error((err as Error).message);
    }
  }
  return (
    <Panel title="Workspace">
      <form onSubmit={rename} className="space-y-3">
        <div className="space-y-1.5"><Label htmlFor="org">Name</Label><Input id="org" name="name" required maxLength={200} defaultValue={membership.org_name} className="bg-background" /></div>
        <Button type="submit" variant="outline" className="w-full">Rename</Button>
      </form>
    </Panel>
  );
}

/** Shown only when the server has GitHub sign-in configured. */
function Account() {
  const { user } = useSession();
  const { data } = useApi<{ github: boolean }>("/api/auth/providers");
  async function link() {
    try {
      const { url } = await api<{ url: string }>("/api/auth/github/link", { method: "POST", credentials: "include" });
      window.location.href = url;
    } catch (err) {
      toast.error((err as Error).message);
    }
  }
  if (!data?.github) return null;
  return (
    <Panel title="GitHub sign-in">
      {user.github_linked
        ? <p className="text-sm text-muted-foreground">Linked to your account.</p>
        : <Button variant="outline" className="w-full" onClick={link}>Link my GitHub account</Button>}
    </Panel>
  );
}
