"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { AttackPaths } from "@/components/landing/attack-paths";
import { Logo } from "@/components/logo";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { API_URL, api, session } from "@/lib/api";

const GITHUB_ERRORS: Record<string, string> = {
  github_not_linked: "An account with this email already exists. Sign in with your password, then link GitHub in Settings.",
  github_email: "Your GitHub account has no verified primary email.",
};

export function AuthForm({ mode }: { mode: "login" | "register" }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [github, setGithub] = useState(false);

  useEffect(() => {
    api<{ github: boolean }>("/api/auth/providers").then((p) => setGithub(p.github)).catch(() => {});
    const problem = GITHUB_ERRORS[new URLSearchParams(window.location.search).get("error") ?? ""];
    if (problem) queueMicrotask(() => setError(problem));
  }, []);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const form = Object.fromEntries(new FormData(e.currentTarget));
    try {
      const { access_token } = await api<{ access_token: string }>(`/api/auth/${mode}`, {
        method: "POST",
        body: JSON.stringify(form),
      });
      session.setToken(access_token);
      router.push("/overview");
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const isLogin = mode === "login";
  return (
    <div className="grid min-h-screen lg:grid-cols-[1fr_1.1fr]">
      <div className="flex flex-col p-6 md:p-10">
        <Logo />
        <div className="m-auto w-full max-w-sm space-y-6 py-10">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">{isLogin ? "Sign in" : "Create your account"}</h1>
            <p className="mt-1.5 text-sm text-muted-foreground">{isLogin ? "Welcome back." : "Your workspace comes with three vulnerable demo bots to attack."}</p>
          </div>
          <form onSubmit={onSubmit} className="space-y-4">
            {!isLogin && (
              <div className="space-y-1.5">
                <Label htmlFor="name">Name</Label>
                <Input id="name" name="name" autoComplete="name" />
              </div>
            )}
            <div className="space-y-1.5">
              <Label htmlFor="email">Email</Label>
              <Input id="email" name="email" type="email" required autoComplete="email" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="password">Password</Label>
              <Input id="password" name="password" type="password" required minLength={isLogin ? 1 : 8}
                autoComplete={isLogin ? "current-password" : "new-password"} />
            </div>
            {error && <p className="text-sm text-critical" role="alert">{error}</p>}
            <Button type="submit" size="lg" className="w-full" disabled={busy}>{busy ? "One moment…" : isLogin ? "Sign in" : "Create account"}</Button>
          </form>
          {github && (
            <Button variant="outline" className="w-full" asChild>
              <a href={`${API_URL}/api/auth/github/login`}><GithubIcon /> Continue with GitHub</a>
            </Button>
          )}
          <p className="text-center text-sm text-muted-foreground">
            {isLogin ? "No account yet? " : "Already have an account? "}
            <Link className="text-brand-ink hover:underline" href={isLogin ? "/register" : "/login"}>
              {isLogin ? "Sign up" : "Sign in"}
            </Link>
          </p>
        </div>
      </div>
      <div className="hidden items-center border-l bg-sidebar p-10 lg:flex"><AttackPaths className="w-full" /></div>
    </div>
  );
}

function GithubIcon() {
  return (
    <svg viewBox="0 0 16 16" className="size-4" fill="currentColor" aria-hidden>
      <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z" />
    </svg>
  );
}
