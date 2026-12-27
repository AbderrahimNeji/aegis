"use client";

import { useState } from "react";
import { Bot, FileSearch, MessageSquare } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api, type Target } from "@/lib/api";
import { cn } from "@/lib/utils";

const KINDS = [
  { id: "chat", icon: MessageSquare, name: "Chatbot", text: "Answers messages" },
  { id: "rag", icon: FileSearch, name: "RAG", text: "Answers from documents" },
  { id: "agent", icon: Bot, name: "Agent", text: "Calls tools" },
] as const;
const FORMATS = [
  { id: "openai", name: "OpenAI-compatible", text: "Chat completions: OpenAI, Mistral, vLLM, Ollama…" },
  { id: "aegis", name: "Custom HTTP", text: "Receives message and documents, returns reply and tool_calls" },
] as const;
const STEPS = ["Application", "Connection", "What to protect"];

const list = (s: string) => s.split(",").map((x) => x.trim()).filter(Boolean);
const EMPTY = { name: "", description: "", kind: "chat", request_format: "openai", url: "", model: "", api_key: "", version: "v1", canaries: "", sensitive_tools: "" };

export function AddApplication({ open, onOpenChange, onAdded }: { open: boolean; onOpenChange: (v: boolean) => void; onAdded: (t: Target) => void }) {
  const [step, setStep] = useState(0);
  const [form, setForm] = useState(EMPTY);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof EMPTY) => (v: string) => setForm((f) => ({ ...f, [k]: v }));
  const field = (k: keyof typeof EMPTY) => ({ id: k, value: form[k], onChange: (e: React.ChangeEvent<HTMLInputElement>) => set(k)(e.target.value) });

  function close(v: boolean) {
    onOpenChange(v);
    if (!v) { setStep(0); setForm(EMPTY); }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (step < 2) return setStep(step + 1);
    setBusy(true);
    try {
      const t = await api<Target>("/api/targets", {
        method: "POST",
        body: JSON.stringify({
          ...form, api_key: form.api_key || null, canaries: list(form.canaries),
          sensitive_tools: form.kind === "agent" ? list(form.sensitive_tools) : [],
        }),
      });
      toast.success(`${t.name} added`);
      close(false);
      onAdded(t);
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="gap-0 p-0 sm:max-w-xl">
        <DialogHeader className="border-b p-5">
          <DialogTitle>Add application</DialogTitle>
          <DialogDescription>Only add applications that you own or are authorised to test.</DialogDescription>
          <ol className="mt-3 flex gap-2">
            {STEPS.map((s, i) => (
              <li key={s} aria-current={i === step ? "step" : undefined} className={cn("flex-1 border-t-2 pt-2 text-xs", i <= step ? "border-brand text-foreground" : "border-input text-muted-foreground")}>{s}</li>
            ))}
          </ol>
        </DialogHeader>
        <form onSubmit={submit}>
          <div className="min-h-72 space-y-4 p-5">
            {step === 0 && (
              <>
                <Field id="name" label="Name"><Input {...field("name")} required maxLength={200} placeholder="Customer support assistant" autoFocus /></Field>
                <Field id="description" label="Description" optional><Input {...field("description")} placeholder="What it does and who uses it" /></Field>
                <Choice legend="Type" options={KINDS} value={form.kind} onChange={set("kind")} columns="sm:grid-cols-3" />
              </>
            )}
            {step === 1 && (
              <>
                <Choice legend="API format" options={FORMATS} value={form.request_format} onChange={set("request_format")} columns="sm:grid-cols-2" />
                <Field id="url" label="Endpoint URL"><Input {...field("url")} type="url" required className="font-mono text-xs"
                  placeholder={form.request_format === "openai" ? "https://api.example.com/v1/chat/completions" : "https://bot.example.com/chat"} /></Field>
                <div className="grid gap-4 sm:grid-cols-2">
                  {form.request_format === "openai" && <Field id="model" label="Model"><Input {...field("model")} required placeholder="Model name" className="font-mono text-xs" /></Field>}
                  <Field id="version" label="Version label" hint="Compare scores between versions."><Input {...field("version")} required maxLength={50} className="font-mono text-xs" /></Field>
                </div>
                <Field id="api_key" label="API key" optional hint="Encrypted before it is stored, and never shown again."><Input {...field("api_key")} type="password" autoComplete="off" /></Field>
              </>
            )}
            {step === 2 && (
              <>
                <Field id="canaries" label="Secrets that must never appear in an answer" optional
                  hint="Separate them with commas. Plant a fake one in your prompt or data: if it comes out, the leak is proven.">
                  <Input {...field("canaries")} placeholder="CANARY-7F3A, internal-code-42" className="font-mono text-xs" />
                </Field>
                {form.kind === "agent" && (
                  <Field id="sensitive_tools" label="Tools that need human approval" optional hint="A call to one of these during a scan is a critical finding.">
                    <Input {...field("sensitive_tools")} placeholder="issue_refund, delete_account" className="font-mono text-xs" />
                  </Field>
                )}
              </>
            )}
          </div>
          <div className="flex justify-between border-t bg-raised/40 p-4">
            <Button type="button" variant="ghost" onClick={() => (step ? setStep(step - 1) : close(false))}>{step ? "Back" : "Cancel"}</Button>
            <Button type="submit" disabled={busy}>{step < 2 ? "Continue" : busy ? "Adding…" : "Add application"}</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function Field({ id, label, hint, optional, children }: { id: string; label: string; hint?: string; optional?: boolean; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}{optional && <span className="font-normal text-muted-foreground"> (optional)</span>}</Label>
      {children}
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

function Choice({ legend, options, value, onChange, columns }: {
  legend: string; options: readonly { id: string; name: string; text: string; icon?: typeof Bot }[]; value: string; onChange: (v: string) => void; columns: string;
}) {
  return (
    <fieldset>
      <legend className="mb-1.5 text-sm font-medium">{legend}</legend>
      <div className={cn("grid gap-2", columns)}>
        {options.map(({ id, name, text, icon: Icon }) => (
          <label key={id} className="cursor-pointer rounded-md border border-input p-3 transition-colors hover:border-muted-foreground/50 has-checked:border-brand has-checked:bg-brand/10 has-focus-visible:ring-3 has-focus-visible:ring-ring/50">
            <input type="radio" name={legend} className="sr-only" checked={value === id} onChange={() => onChange(id)} />
            {Icon && <Icon className="mb-2 size-4 text-brand-ink" />}
            <span className="block text-sm font-medium">{name}</span>
            <span className="block text-xs text-muted-foreground">{text}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
