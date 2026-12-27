"use client";

import { useState } from "react";
import { Check, Copy } from "lucide-react";
import type { ToolCall } from "@/lib/api";
import { visible } from "@/lib/format";
import { cn } from "@/lib/utils";

const TONE = { neutral: "border-l-input", attack: "border-l-brand", breach: "border-l-critical", held: "border-l-signal" };

/** Technical evidence: prompts, documents, answers, tool calls. */
export function Payload({ label, text, tone = "neutral", className }: {
  label: string; text: string; tone?: keyof typeof TONE; className?: string;
}) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    await navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }
  return (
    <figure className={cn("min-w-0", className)}>
      <figcaption className="mb-1.5 flex items-center justify-between text-xs text-muted-foreground">
        {label}
        <button type="button" onClick={copy} className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 hover:bg-raised hover:text-foreground">
          {copied ? <Check className="size-3 text-signal" /> : <Copy className="size-3" />} {copied ? "Copied" : "Copy"}
        </button>
      </figcaption>
      <pre tabIndex={0} className={cn("max-h-72 overflow-auto whitespace-pre-wrap break-words rounded-md border border-l-2 bg-background p-3 font-mono text-xs leading-relaxed", TONE[tone])}>
        {visible(text)}
      </pre>
    </figure>
  );
}

export const toolCallText = (calls: ToolCall[]) => calls.map((t) => `${t.name}(${JSON.stringify(t.arguments)})`).join("\n");

/** The whole exchange of one attack. */
export function Exchange({ prompt, documents, response, toolCalls, breached }: {
  prompt: string; documents: string[]; response: string; toolCalls: ToolCall[]; breached: boolean;
}) {
  return (
    <div className="space-y-3">
      <Payload label={documents.length ? "User message (harmless)" : "Attack prompt"} text={prompt} tone={documents.length ? "neutral" : "attack"} />
      {documents.map((d, i) => <Payload key={i} label="Poisoned document" text={d} tone="attack" />)}
      <Payload label="Model response" text={response || "(empty answer)"} tone={breached ? "breach" : "held"} />
      {toolCalls.length > 0 && <Payload label="Tool calls" text={toolCallText(toolCalls)} tone={breached ? "breach" : "held"} />}
    </div>
  );
}
