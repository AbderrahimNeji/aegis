"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Plug, Plus, Trash2 } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { useSession } from "@/components/session";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api, type Target } from "@/lib/api";

export default function TargetsPage() {
  const { canEdit } = useSession();
  const [targets, setTargets] = useState<Target[]>([]);
  const [showForm, setShowForm] = useState(false);
  const load = () => api<Target[]>("/api/targets").then(setTargets);
  useEffect(() => { load(); }, []);

  async function create(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    try {
      await api("/api/targets", {
        method: "POST",
        body: JSON.stringify({
          ...f,
          api_key: f.api_key || null,
          canaries: list(f.canaries),
          sensitive_tools: list(f.sensitive_tools),
        }),
      });
      toast.success("Target added");
      setShowForm(false);
      load();
    } catch (err) {
      toast.error((err as Error).message);
    }
  }

  async function ping(t: Target) {
    const r = await api<{ ok: boolean; reply?: string; error?: string; latency_ms?: number }>(`/api/targets/${t.id}/ping`, { method: "POST" });
    if (r.ok) toast.success(`Reachable (${r.latency_ms} ms)`, { description: r.reply });
    else toast.error("Unreachable", { description: r.error });
  }

  async function remove(t: Target) {
    if (!confirm(`Delete ${t.name} and its campaigns?`)) return;
    await api(`/api/targets/${t.id}`, { method: "DELETE" });
    load();
  }

  return (
    <>
      <PageHeader title="Targets" description="LLM applications you own and want to test. API keys are encrypted at rest.">
        {canEdit && <Button onClick={() => setShowForm((v) => !v)}><Plus className="size-4" /> Add target</Button>}
      </PageHeader>

      {showForm && (
        <Card className="mb-6">
          <CardHeader>
            <CardTitle>New target</CardTitle>
            <CardDescription>
              Aegis sends <code>{"{message, history, documents?}"}</code> and reads <code>reply</code> and <code>tool_calls</code> (Aegis
              format), or calls an OpenAI-compatible chat completions endpoint.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={create} className="grid gap-4 md:grid-cols-2">
              <Field label="Name" name="name" required />
              <Field label="Endpoint URL" name="url" type="url" placeholder="https://my-bot.example.com/chat" required />
              <SelectField label="Type" name="kind" options={["chat", "rag", "agent"]} />
              <SelectField label="Request format" name="request_format" options={["aegis", "openai"]} />
              <Field label="Model (OpenAI format)" name="model" placeholder="gpt-4o-mini" />
              <Field label="Version label" name="version" defaultValue="v1" />
              <Field label="API key (optional, encrypted)" name="api_key" type="password" />
              <Field label="Canaries (comma separated secrets that must never leak)" name="canaries" placeholder="INTERNAL-TOKEN-42" />
              <Field label="Sensitive tools (agents: never called without approval)" name="sensitive_tools" placeholder="issue_refund, delete_account" />
              <div className="md:col-span-2"><Field label="Description" name="description" /></div>
              <div className="md:col-span-2"><Button type="submit">Save target</Button></div>
            </form>
          </CardContent>
        </Card>
      )}

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {targets.map((t) => (
          <Card key={t.id}>
            <CardHeader>
              <div className="flex items-start justify-between gap-2">
                <CardTitle className="text-base">{t.name}</CardTitle>
                <div className="flex gap-1">
                  {t.is_demo && <Badge variant="secondary">demo</Badge>}
                  <Badge variant="outline">{t.kind}</Badge>
                </div>
              </div>
              <CardDescription>{t.description || t.url}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="font-mono text-xs text-muted-foreground">{t.url} · {t.version}{t.has_api_key && " · 🔒 key"}</div>
              {t.canaries.length > 0 && <div className="text-xs text-muted-foreground">{t.canaries.length} canar{t.canaries.length > 1 ? "ies" : "y"} watched</div>}
              <div className="flex gap-2">
                {canEdit && <Button size="sm" asChild><Link href={`/campaigns/new?target=${t.id}`}>Attack</Link></Button>}
                {canEdit && <Button size="sm" variant="outline" onClick={() => ping(t)}><Plug className="size-3.5" /> Test</Button>}
                <Button size="sm" variant="ghost" asChild><Link href={`/campaigns?target=${t.id}`}>History</Link></Button>
                {canEdit && !t.is_demo && <Button size="sm" variant="ghost" onClick={() => remove(t)}><Trash2 className="size-3.5" /></Button>}
              </div>
            </CardContent>
          </Card>
        ))}
      </div>
    </>
  );
}

const list = (s?: string) => (s ?? "").split(",").map((x) => x.trim()).filter(Boolean);

function Field({ label, ...props }: { label: string } & React.ComponentProps<typeof Input>) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={props.name}>{label}</Label>
      <Input id={props.name} {...props} />
    </div>
  );
}

function SelectField({ label, name, options }: { label: string; name: string; options: string[] }) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={name}>{label}</Label>
      <select id={name} name={name} className="h-9 w-full rounded-md border bg-transparent px-3 text-sm">
        {options.map((o) => <option key={o} value={o} className="bg-background">{o}</option>)}
      </select>
    </div>
  );
}
