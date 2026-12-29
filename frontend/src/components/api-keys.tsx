"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Panel } from "@/components/page-header";
import { Payload } from "@/components/payload";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { API_URL, api, type ApiKey } from "@/lib/api";
import { timeAgo } from "@/lib/format";
import { useApi } from "@/lib/use-api";

const workflow = `name: LLM security
on: [pull_request, push]

jobs:
  aegis:
    runs-on: ubuntu-latest
    steps:
      - uses: AbderrahimNeji/aegis@main
        with:
          api-url: ${API_URL}
          api-key: \${{ secrets.AEGIS_API_KEY }}
          application: "Name of your application"
          min-score: 70
          max-drop: 5`;

/** Keys for CI jobs, and the workflow that uses them. */
export function ApiKeys() {
  const { data: keys, reload } = useApi<ApiKey[]>("/api/orgs/current/keys");
  const [open, setOpen] = useState(false);
  const [created, setCreated] = useState<string | null>(null);
  const [help, setHelp] = useState(false);
  const [now] = useState(() => Date.now());

  async function create(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.currentTarget));
    try {
      const body = JSON.stringify({ ...f, expires_in_days: f.expires_in_days ? Number(f.expires_in_days) : null });
      setCreated((await api<{ key: string }>("/api/orgs/current/keys", { method: "POST", body })).key);
      reload();
    } catch (err) {
      toast.error((err as Error).message);
    }
  }

  async function revoke(k: ApiKey) {
    try {
      await api(`/api/orgs/current/keys/${k.id}`, { method: "DELETE" });
      toast.success(`${k.name} revoked`);
    } catch (err) {
      toast.error((err as Error).message);
    }
    reload();
  }

  return (
    <Panel title="API keys" description="Run scans from a CI job and fail the build when the score drops." flush
      action={<Button size="sm" onClick={() => { setCreated(null); setOpen(true); }}>Create a key</Button>}>
      {!!keys?.length && (
        <ul className="mt-2 divide-y border-t">
          {keys.map((k) => {
            const expired = k.expires_at && Date.parse(k.expires_at) < now;
            return (
              <li key={k.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-5 py-3 text-sm">
                <div className="min-w-0 flex-1 basis-52">
                  <p className="truncate font-medium">{k.name} <span className="ml-1 font-mono text-xs font-normal text-muted-foreground">{k.prefix}…</span></p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    <span className="capitalize">{k.role}</span>, {k.last_used_at ? `used ${timeAgo(k.last_used_at)}` : "never used"}, {" "}
                    <span className={expired ? "text-critical" : undefined}>{!k.expires_at ? "no expiry" : `${expired ? "expired" : "expires"} ${new Date(k.expires_at).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}`}</span>
                    {k.created_by && `, by ${k.created_by}`}
                  </p>
                </div>
                <Button size="sm" variant="ghost" onClick={() => revoke(k)}>Revoke</Button>
              </li>
            );
          })}
        </ul>
      )}
      <div className="border-t px-5 py-4 [&:first-child]:mt-3">
        <Button size="sm" variant="ghost" className="-ml-2.5" aria-expanded={help} onClick={() => setHelp(!help)}>{help ? "Hide" : "Show"} the GitHub Actions workflow</Button>
        {help && <Payload className="mt-3" label=".github/workflows/llm-security.yml" text={workflow} />}
      </div>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{created ? "Copy your key" : "New API key"}</DialogTitle>
            <DialogDescription>{created ? "It will not be shown again. In GitHub, save it as the secret AEGIS_API_KEY." : "It acts on this workspace only, and can never manage members or keys."}</DialogDescription>
          </DialogHeader>
          {created ? (
            <><Payload label="API key" text={created} tone="attack" /><Button onClick={() => setOpen(false)}>Done</Button></>
          ) : (
            <form onSubmit={create} className="space-y-4">
              <div className="space-y-1.5"><Label htmlFor="key-name">Name</Label><Input id="key-name" name="name" required maxLength={100} autoFocus placeholder="GitHub Actions" /></div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5"><Label htmlFor="key-role">Can</Label>
                  <NativeSelect id="key-role" name="role" className="w-full"><option value="engineer">Run scans</option><option value="viewer">Read only</option></NativeSelect></div>
                <div className="space-y-1.5"><Label htmlFor="key-days">Expires</Label>
                  <NativeSelect id="key-days" name="expires_in_days" defaultValue="90" className="w-full"><option value="30">In 30 days</option><option value="90">In 90 days</option><option value="365">In a year</option><option value="">Never</option></NativeSelect></div>
              </div>
              <Button type="submit" className="w-full">Create key</Button>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </Panel>
  );
}
