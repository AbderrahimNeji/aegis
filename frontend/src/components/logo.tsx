import Link from "next/link";

/** A shield made of two halves: the left one holds, the right one is being tested. */
export function LogoMark({ className = "size-7" }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden>
      <path d="M14.5 3.2 5 6.8v8.6c0 6.2 3.9 10.8 9.5 13.2z" fill="var(--brand)" />
      <path d="M17.5 3.2 27 6.8v3.4l-9.5 3.6zM17.5 17l9.2-3.5v1.9c0 1-.1 2-.3 2.900l-8.900 3.400zM17.5 24.900l7.300-2.800c-1.600 2.800-4.200 5-7.300 6.500z" fill="var(--signal)" />
    </svg>
  );
}

export function Logo({ href = "/" }: { href?: string }) {
  return (
    <Link href={href} className="flex items-center gap-2.5 text-[17px] font-semibold tracking-tight">
      <LogoMark /> Aegis
    </Link>
  );
}
