"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { session } from "@/lib/api";

export default function OAuthCallback() {
  const router = useRouter();
  useEffect(() => {
    const token = new URLSearchParams(window.location.hash.slice(1)).get("token");
    if (token) {
      session.setToken(token);
      router.replace("/dashboard");
    } else {
      router.replace("/login");
    }
  }, [router]);
  return <p className="p-10 text-center text-muted-foreground">Signing you in…</p>;
}
