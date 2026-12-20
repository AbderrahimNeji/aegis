import Link from "next/link";
import { Bot, Dna, FileText, Gauge, ShieldCheck, Swords } from "lucide-react";
import { Logo } from "@/components/logo";
import { Button } from "@/components/ui/button";

const FEATURES = [
  { icon: Swords, title: "Attacker agents", text: "LangGraph agents generate prompt injections, jailbreaks and leakage attempts against your LLM app." },
  { icon: Dna, title: "Evolving attacks", text: "Blocked attacks are mutated (encodings, obfuscation, role-play, language switch) until they get through." },
  { icon: Gauge, title: "Judge with evidence", text: "A judge agent checks canaries, markers and prompt overlap, and keeps the full transcript as proof." },
  { icon: FileText, title: "Security report", text: "Global and per-category score mapped to the OWASP Top 10 for LLM, suggested fixes, PDF export." },
  { icon: Bot, title: "Demo sandbox", text: "Three intentionally vulnerable bots (bank, HR, e-commerce) so you can try it with zero setup." },
  { icon: ShieldCheck, title: "Aegis Shield (soon)", text: "A firewall proxy with a fine-tuned injection classifier, PII filtering and measured latency." },
];

const OWASP = ["Prompt Injection", "Sensitive Info Disclosure", "Supply Chain", "Data & Model Poisoning", "Improper Output Handling",
  "Excessive Agency", "System Prompt Leakage", "Vector & Embedding Weaknesses", "Misinformation", "Unbounded Consumption"];

export default function Landing() {
  return (
    <div className="grid-bg min-h-screen">
      <header className="mx-auto flex max-w-6xl items-center justify-between px-6 py-5">
        <Logo />
        <nav className="flex items-center gap-2">
          <Button variant="ghost" asChild><Link href="/login">Sign in</Link></Button>
          <Button asChild><Link href="/register">Get started</Link></Button>
        </nav>
      </header>

      <section className="mx-auto max-w-4xl px-6 pb-20 pt-16 text-center">
        <p className="mb-4 inline-block rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-xs text-emerald-300">
          Red-teaming + firewall for LLM applications
        </p>
        <h1 className="text-balance text-5xl font-bold tracking-tight md:text-6xl">
          Attack your own AI <span className="text-emerald-400">before someone else does.</span>
        </h1>
        <p className="mx-auto mt-6 max-w-2xl text-lg text-muted-foreground">
          Aegis unleashes evolving attacker agents on your chatbot, RAG or agent, scores how it holds up against the OWASP Top 10
          for LLM, and shows exactly which prompts broke it.
        </p>
        <div className="mt-8 flex justify-center gap-3">
          <Button size="lg" asChild><Link href="/register">Run a free campaign</Link></Button>
          <Button size="lg" variant="outline" asChild><a href="https://github.com/AbderrahimNeji/aegis">View on GitHub</a></Button>
        </div>
      </section>

      <section className="mx-auto grid max-w-6xl gap-4 px-6 pb-20 md:grid-cols-3">
        {FEATURES.map(({ icon: Icon, title, text }) => (
          <div key={title} className="rounded-xl border bg-card/60 p-6 backdrop-blur">
            <Icon className="mb-3 size-5 text-emerald-400" />
            <h3 className="font-semibold">{title}</h3>
            <p className="mt-2 text-sm text-muted-foreground">{text}</p>
          </div>
        ))}
      </section>

      <section className="mx-auto max-w-6xl px-6 pb-24">
        <h2 className="mb-6 text-center text-2xl font-semibold">Mapped to the OWASP Top 10 for LLM Applications</h2>
        <div className="grid gap-2 sm:grid-cols-2 md:grid-cols-5">
          {OWASP.map((name, i) => (
            <div key={name} className="rounded-lg border bg-card/40 px-3 py-2 text-sm">
              <span className="font-mono text-xs text-emerald-400">LLM{String(i + 1).padStart(2, "0")}</span>
              <div>{name}</div>
            </div>
          ))}
        </div>
      </section>

      <footer className="border-t py-8 text-center text-sm text-muted-foreground">
        Aegis · defensive security tooling: only test applications you own or are authorised to test.
      </footer>
    </div>
  );
}
