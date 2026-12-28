"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Payload } from "@/components/payload";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Slider } from "@/components/ui/slider";
import { api, type ShieldApp, type ShieldOverview, type ShieldSettings } from "@/lib/api";
import { cn } from "@/lib/utils";

const CHECKS: { id: keyof ShieldSettings; title: string; text: string }[] = [
  { id: "protect_secrets", title: "Protect secrets", text: "Block answers that contain a declared secret or the system prompt." },
  { id: "approve_tools", title: "Hold sensitive tools", text: "Block answers that call a tool declared as sensitive." },
  { id: "mask_pii", title: "Mask personal data", text: "IBANs, card numbers, emails and phones before the model; IBANs and card numbers in answers." },
  { id: "clean_output", title: "Clean answers", text: "Escape scripts and turn remote images into links." },
];

export function ShieldSetup({ app, proxyUrl, classifier, onClose, onChange }: {
  app: ShieldApp; proxyUrl: string; classifier: ShieldOverview["classifier"]; onClose: () => void; onChange: () => void;
}) {
  const [s, setS] = useState<ShieldSettings>({
    mode: app.mode, threshold: app.threshold, mask_pii: app.mask_pii, protect_secrets: app.protect_secrets, approve_tools: app.approve_tools, clean_output: app.clean_output,
  });
  const [key, setKey] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const base = `/api/shield/${app.target.id}`;
  const threshold = s.threshold ?? classifier?.threshold ?? 0.5;

  async function act(fn: () => Promise<unknown>, done?: string) {
    setBusy(true);
    try {
      await fn();
      if (done) toast.success(done);
      onChange();
    } catch (e) {
      toast.error((e as Error).message);
    }
    setBusy(false);
  }
  const save = () => act(() => api(base, { method: "PUT", body: JSON.stringify(s) }), "Settings saved");
  const createKey = () => act(async () => setKey((await api<{ key: string }>(`${base}/key`, { method: "POST" })).key));
  const revoke = () => act(async () => { await api(`${base}/key`, { method: "DELETE" }); setKey(null); }, "Key revoked");

  const shown = key ?? "YOUR_SHIELD_KEY";
  const snippet = app.target.request_format === "openai"
    ? `from openai import OpenAI\n\nclient = OpenAI(\n    base_url="${proxyUrl}/v1",\n    api_key="${shown}",\n)`
    : `curl ${proxyUrl}/v1/chat \\\n  -H "Authorization: Bearer ${shown}" \\\n  -H "Content-Type: application/json" \\\n  -d '{"message": "Hello!"}'`;

  return (
    <Sheet open onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="w-full gap-0 sm:max-w-xl">
        <SheetHeader className="border-b px-6 py-5">
          <SheetTitle>{app.target.name}</SheetTitle>
          <SheetDescription>Send the traffic of this application through Shield.</SheetDescription>
        </SheetHeader>
        <div className="flex-1 space-y-7 overflow-y-auto px-6 py-5">
          <section>
            <h3 className="text-sm font-medium">Key</h3>
            <p className="mt-1 text-xs text-muted-foreground">
              {key ? "Copy it now: it will not be shown again." : app.active ? <>Active key: <span className="font-mono">{app.key_prefix}…</span>. A new key replaces it at once.</> : "The key tells Shield which application is calling."}
            </p>
            {key && <Payload className="mt-3" label="Shield key" text={key} tone="attack" />}
            <div className="mt-3 flex gap-2">
              <Button size="sm" variant={app.active || key ? "outline" : "default"} disabled={busy} onClick={createKey}>{app.active || key ? "Replace the key" : "Create a key"}</Button>
              {(app.active || key) && <Button size="sm" variant="ghost" disabled={busy} onClick={revoke}>Revoke</Button>}
            </div>
            <Payload className="mt-4" label={app.target.request_format === "openai" ? "Python, OpenAI SDK" : "Command line"} text={snippet} />
          </section>

          <section>
            <h3 className="text-sm font-medium">Mode</h3>
            <div role="radiogroup" aria-label="Mode" className="mt-3 grid gap-2.5 sm:grid-cols-2">
              {([["block", "Block", "Stops attacks and cleans answers."], ["monitor", "Monitor", "Records detections and changes nothing."]] as const).map(([id, name, text]) => (
                <button key={id} type="button" role="radio" aria-checked={s.mode === id} onClick={() => setS({ ...s, mode: id })}
                  className={cn("rounded-md border p-3.5 text-left outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring/50", s.mode === id ? "border-brand bg-brand/10" : "border-input hover:border-muted-foreground/50")}>
                  <span className="text-sm font-medium">{name}</span><span className="mt-1 block text-xs text-muted-foreground">{text}</span>
                </button>
              ))}
            </div>
          </section>

          <section>
            <div className="flex items-baseline justify-between">
              <Label id="threshold">Classifier threshold</Label>
              <span className="font-mono text-sm">{threshold.toFixed(2)}{s.threshold == null && <span className="ml-2 font-sans text-xs text-muted-foreground">default</span>}</span>
            </div>
            <Slider className="mt-3" aria-labelledby="threshold" min={0.05} max={1} step={0.01} disabled={!classifier} value={[threshold]} onValueChange={([v]) => setS({ ...s, threshold: v })} />
            <p className="mt-2 flex justify-between text-xs text-muted-foreground"><span>Blocks more</span><span>Fewer false alarms</span></p>
            {s.threshold != null && <Button size="sm" variant="ghost" className="mt-1 -ml-2.5 text-xs" onClick={() => setS({ ...s, threshold: null })}>Use the default</Button>}
          </section>

          <section className="space-y-3.5">
            <h3 className="text-sm font-medium">Checks</h3>
            {CHECKS.map((c) => (
              <label key={c.id} className="flex cursor-pointer gap-3">
                <Checkbox className="mt-0.5" checked={s[c.id] === true} onCheckedChange={(v) => setS({ ...s, [c.id]: v === true })} />
                <span><span className="text-sm">{c.title}</span><span className="block text-xs text-muted-foreground">{c.text}</span></span>
              </label>
            ))}
          </section>
        </div>
        <SheetFooter className="border-t px-6 py-4"><Button disabled={busy} onClick={save}>Save settings</Button></SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
