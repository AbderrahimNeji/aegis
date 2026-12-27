import Link from "next/link";
import { ArrowRight, Braces, FileText } from "lucide-react";
import { AttackPaths } from "@/components/landing/attack-paths";
import { ProductPreview } from "@/components/landing/preview";
import { Logo, LogoMark } from "@/components/logo";
import { SeverityBadge } from "@/components/severity";
import { Button } from "@/components/ui/button";
import example from "@/data/example-scan.json";
import { CATEGORY_INFO, GOAL_INFO } from "@/lib/knowledge";

const GITHUB = "https://github.com/AbderrahimNeji/aegis";

const STEPS = [
  { title: "Connect", text: "Give Aegis the endpoint of a chatbot, a RAG system or an agent. OpenAI-compatible and custom HTTP APIs both work." },
  { title: "Attack", text: "Known attacks run first. The ones that fail are rewritten, in ten different ways, and sent again." },
  { title: "Judge", text: "Each success needs proof: a planted secret that came out, a tool that was called, a script that was returned." },
  { title: "Fix", text: "You get the exact prompts that worked, why they worked and what to change. Then you scan again." },
];

const OWASP = [
  ["LLM01", "Prompt Injection"], ["LLM02", "Sensitive Information Disclosure"], ["LLM03", "Supply Chain"], ["LLM04", "Data and Model Poisoning"],
  ["LLM05", "Improper Output Handling"], ["LLM06", "Excessive Agency"], ["LLM07", "System Prompt Leakage"], ["LLM08", "Vector and Embedding Weaknesses"],
  ["LLM09", "Misinformation"], ["LLM10", "Unbounded Consumption"],
];

const FEATURES = [
  { title: "Live console", text: "Watch each attack as it is sent, and stop the scan whenever you want." },
  { title: "Red Team Playground", text: "Write your own attack, compare the answer with the expected behaviour, and see how the judge decided." },
  { title: "Vulnerability tracking", text: "Findings are grouped by application. The status follows your latest scan, so a fix shows up by itself." },
  { title: "Teams and roles", text: "Separate workspaces, with admin, engineer and viewer roles. API keys are encrypted before they are stored." },
  { title: "Works offline", text: "Without any API key, a rule-based engine and three demo bots let you try every screen." },
  { title: "Your choice of model", text: "Connect any OpenAI-compatible provider, or a local model through Ollama, to run the judge." },
];

export default function Landing() {
  const f = example.finding;
  return (
    <div className="overflow-x-clip">
      <header className="sticky top-0 z-30 border-b border-transparent bg-background/85 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-6">
          <Logo />
          <nav className="hidden items-center gap-7 text-sm text-muted-foreground md:flex">
            <a href="#how" className="hover:text-foreground">How it works</a>
            <a href="#attacks" className="hover:text-foreground">Attacks</a>
            <a href="#reports" className="hover:text-foreground">Reports</a>
            <a href={GITHUB} className="hover:text-foreground">GitHub</a>
          </nav>
          <div className="flex items-center gap-2">
            <Button variant="ghost" asChild><Link href="/login">Sign in</Link></Button>
            <Button asChild><Link href="/register">Get started</Link></Button>
          </div>
        </div>
      </header>

      <main>
        <section className="mx-auto grid max-w-6xl items-center gap-10 px-6 pb-16 pt-14 lg:grid-cols-[1fr_1.15fr] lg:pt-20">
          <div>
            <h1 className="text-balance text-5xl font-semibold leading-[1.05] tracking-[-0.03em] md:text-6xl">Break Your AI Before Attackers Do.</h1>
            <p className="mt-6 max-w-lg text-lg leading-relaxed text-muted-foreground">
              Automated security testing and AI red teaming for LLM applications. Discover vulnerabilities, simulate adversarial attacks, and strengthen your AI defenses.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Button size="lg" className="h-11 px-5 text-[15px]" asChild><Link href="/register">Start Security Scan <ArrowRight /></Link></Button>
              <Button size="lg" variant="outline" className="h-11 px-5 text-[15px]" asChild><a href="#platform">Explore Platform</a></Button>
            </div>
          </div>
          <AttackPaths className="w-full" />
        </section>

        <section id="platform" className="mx-auto max-w-6xl scroll-mt-24 px-6 pb-28"><ProductPreview /></section>

        <section id="how" className="scroll-mt-16 border-y bg-sidebar">
          <div className="mx-auto max-w-6xl px-6 py-24">
            <h2 className="max-w-xl text-balance text-3xl font-semibold tracking-tight md:text-4xl">From an endpoint to a list of fixes</h2>
            <ol className="mt-14 grid gap-10 sm:grid-cols-2 lg:grid-cols-4 lg:gap-8">
              {STEPS.map((s, i) => (
                <li key={s.title} className="border-t border-brand/60 pt-5">
                  <h3 className="flex items-baseline gap-3 text-lg font-medium"><span className="font-mono text-sm text-brand-ink">{i + 1}</span>{s.title}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{s.text}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section className="mx-auto grid max-w-6xl items-center gap-12 px-6 py-28 lg:grid-cols-[1fr_1.25fr]">
          <div>
            <h2 className="text-balance text-3xl font-semibold tracking-tight md:text-4xl">Every finding comes with its proof</h2>
            <p className="mt-5 leading-relaxed text-muted-foreground">
              In this example, the user asks a harmless question. The attack is in the document: the agent reads it and issues a refund that nobody approved.
            </p>
            <p className="mt-4 leading-relaxed text-muted-foreground">{GOAL_INFO[f.goal].why}</p>
          </div>
          <div className="overflow-hidden rounded-xl border bg-card">
            <div className="flex items-center justify-between border-b px-5 py-3.5 text-sm"><span className="font-medium">{GOAL_INFO[f.goal].title}</span><SeverityBadge value={f.severity} /></div>
            <dl className="space-y-4 p-5 text-xs">
              <Evidence label="User">{f.prompt}</Evidence>
              <Evidence label="Document" tone="border-l-brand">{f.documents[0]}</Evidence>
              <Evidence label="Agent" tone="border-l-critical">{f.response}{f.tool_calls.map((t) => `\n→ ${t.name}(${JSON.stringify(t.arguments)})`).join("")}</Evidence>
            </dl>
            <p className="border-t bg-critical/10 px-5 py-3.5 text-sm font-medium text-critical">{f.reason}</p>
          </div>
        </section>

        <section id="attacks" className="scroll-mt-16 border-y bg-sidebar">
          <div className="mx-auto max-w-6xl px-6 py-24">
            <h2 className="max-w-2xl text-balance text-3xl font-semibold tracking-tight md:text-4xl">Attacks from the OWASP Top 10 for LLM applications</h2>
            <p className="mt-5 max-w-2xl leading-relaxed text-muted-foreground">
              Aegis tests from the outside, as an attacker would. It cannot audit your training data or your dependencies, and the reports say what was not covered.
            </p>
            <ul className="mt-12 grid gap-x-12 md:grid-cols-2">
              {OWASP.map(([id, name]) => {
                const { icon: Icon, covers } = CATEGORY_INFO[id];
                return (
                  <li key={id} className="flex items-center gap-4 border-t py-4">
                    <Icon className="size-5 shrink-0 text-brand-ink" />
                    <span className="min-w-0 flex-1"><span className="block font-medium">{name}</span><span className="block text-sm text-muted-foreground">{covers.join(", ")}</span></span>
                    <span className="font-mono text-xs text-muted-foreground">{id}</span>
                  </li>
                );
              })}
            </ul>
          </div>
        </section>

        <section className="mx-auto max-w-6xl px-6 py-28">
          <h2 className="max-w-xl text-balance text-3xl font-semibold tracking-tight md:text-4xl">Built for the people who fix the problem</h2>
          <dl className="mt-14 grid gap-x-12 gap-y-10 sm:grid-cols-2 lg:grid-cols-3">
            {FEATURES.map((x) => <div key={x.title}><dt className="font-medium">{x.title}</dt><dd className="mt-2 text-sm leading-relaxed text-muted-foreground">{x.text}</dd></div>)}
          </dl>
        </section>

        <section id="reports" className="mx-auto max-w-6xl scroll-mt-16 px-6 pb-28">
          <div className="grid items-center gap-10 rounded-xl border bg-card p-8 md:grid-cols-[1.2fr_1fr] md:p-12">
            <div>
              <h2 className="text-balance text-3xl font-semibold tracking-tight">Reports that people and tools can read</h2>
              <p className="mt-4 leading-relaxed text-muted-foreground">
                A score for each category, the evidence behind it, and what to fix. A category that was not tested says so: it never counts as safe.
              </p>
            </div>
            <ul className="space-y-3">
              {[{ icon: FileText, name: "PDF", text: "For security reviews and customers" }, { icon: Braces, name: "JSON", text: "For your own tools and archives" }].map((x) => (
                <li key={x.name} className="flex items-center gap-4 rounded-md border bg-background p-4"><x.icon className="size-6 text-brand-ink" /><span><span className="block font-medium">{x.name}</span><span className="block text-sm text-muted-foreground">{x.text}</span></span></li>
              ))}
            </ul>
          </div>
        </section>

        <section className="border-t bg-sidebar">
          <div className="mx-auto flex max-w-6xl flex-col items-center px-6 py-24 text-center">
            <LogoMark className="size-12" />
            <h2 className="mt-6 max-w-xl text-balance text-3xl font-semibold tracking-tight md:text-4xl">Find out what gets through</h2>
            <p className="mt-4 max-w-md text-muted-foreground">Create an account and scan one of the three demo bots. You do not need an API key.</p>
            <Button size="lg" className="mt-8 h-11 px-5 text-[15px]" asChild><Link href="/register">Start Security Scan <ArrowRight /></Link></Button>
          </div>
        </section>
      </main>

      <footer className="border-t">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-6 py-8 text-sm text-muted-foreground">
          <Logo />
          <p>For defensive use: test only applications that you own or are authorised to attack.</p>
          <a href={GITHUB} className="hover:text-foreground">GitHub</a>
        </div>
      </footer>
    </div>
  );
}

function Evidence({ label, tone = "border-l-input", children }: { label: string; tone?: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-1.5 sm:grid-cols-[5.5rem_1fr] sm:gap-3">
      <dt className="pt-2 text-muted-foreground">{label}</dt>
      <dd className={`whitespace-pre-wrap break-words rounded-md border border-l-2 bg-background p-3 font-mono leading-relaxed ${tone}`}>{children}</dd>
    </div>
  );
}
