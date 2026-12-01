"use client";

import Link from "next/link";
import { AudioLines } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { useHistoryHydrated } from "@/hooks/use-hydrated";
import { formatTimestamp } from "@/lib/format";
import { MODE_DEFINITIONS } from "@/lib/seed-audio/modes";
import { useHistoryStore } from "@/stores/history";

const RECENT_COUNT = 4;

export function RecentGenerations() {
  const hydrated = useHistoryHydrated();
  const entries = useHistoryStore((state) => state.entries);

  if (!hydrated) return <Skeleton className="h-24 w-full rounded-xl" />;
  if (entries.length === 0) {
    return (
      <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed bg-card/50 px-6 py-8 text-center sm:flex-row sm:text-left">
        <span className="flex size-11 shrink-0 items-center justify-center rounded-xl border bg-card text-muted-foreground"><AudioLines className="size-5" /></span>
        <div>
          <p className="text-sm font-medium">Your next great sound starts here</p>
          <p className="mt-1 text-xs leading-relaxed text-muted-foreground">Choose a studio above. Your recent creations will be waiting here.</p>
        </div>
      </div>
    );
  }

  return (
    <ul className="divide-y overflow-hidden rounded-2xl border bg-card shadow-[var(--shadow-panel)]">
      {entries.slice(0, RECENT_COUNT).map((entry) => (
        <li key={entry.id}>
          <Link href="/history" className="flex items-center gap-3 px-4 py-3 transition-colors hover:bg-muted/50">
            <Badge variant="secondary">{MODE_DEFINITIONS[entry.mode].title}</Badge>
            <span className="min-w-0 flex-1 truncate text-sm">{entry.prompt}</span>
            <span className="hidden shrink-0 text-xs text-muted-foreground sm:block">{formatTimestamp(entry.createdAt)}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
