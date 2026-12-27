import { CircleAlert, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

export function EmptyState({ icon: Icon, title, text, children, className }: {
  icon: LucideIcon; title: string; text: string; children?: React.ReactNode; className?: string;
}) {
  return (
    <div className={cn("flex flex-col items-center px-6 py-14 text-center", className)}>
      <span className="mb-4 flex size-11 items-center justify-center rounded-lg border bg-raised text-brand-ink"><Icon className="size-5" /></span>
      <h3 className="font-medium">{title}</h3>
      <p className="mt-1 max-w-sm text-sm text-muted-foreground">{text}</p>
      {children && <div className="mt-5 flex gap-2">{children}</div>}
    </div>
  );
}

export function ErrorState({ message, retry }: { message: string; retry?: () => void }) {
  return (
    <div role="alert" className="flex flex-wrap items-center gap-3 rounded-lg border border-critical/40 bg-critical/5 px-4 py-3 text-sm">
      <CircleAlert className="size-4 text-critical" />
      <span className="flex-1">Could not load this data: {message}</span>
      {retry && <Button size="sm" variant="outline" onClick={retry}>Try again</Button>}
    </div>
  );
}

export function PageSkeleton() {
  return (
    <div aria-busy aria-label="Loading" className="space-y-4">
      <div className="grid gap-4 md:grid-cols-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-36 bg-card" />)}</div>
      <Skeleton className="h-72 bg-card" />
    </div>
  );
}
