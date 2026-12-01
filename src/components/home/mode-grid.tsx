import { ArrowUpRight, BookOpen } from "lucide-react";
import Link from "next/link";
import { MODE_HREFS, MODE_ICONS } from "@/components/layout/nav-items";
import { MODE_DEFINITIONS, STUDIO_MODES } from "@/lib/seed-audio/modes";

export function ModeGrid() {
  return (
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
      {STUDIO_MODES.map((mode, index) => {
        const Icon = MODE_ICONS[mode];
        const { title, description } = MODE_DEFINITIONS[mode];
        return (
          <Link
            key={mode}
            href={MODE_HREFS[mode]}
            className="group relative flex flex-col gap-4 rounded-2xl border bg-card p-5 shadow-[var(--shadow-panel)] transition-[border-color,box-shadow,transform] duration-200 hover:-translate-y-0.5 hover:border-brand/40 hover:shadow-lg focus-visible:ring-2 focus-visible:ring-brand/40"
          >
            <div className="flex items-center justify-between">
              <span className="flex size-10 items-center justify-center rounded-xl border border-brand/10 bg-brand-soft text-brand transition-colors group-hover:bg-brand group-hover:text-brand-foreground">
                <Icon className="size-5" />
              </span>
              <span className="font-mono text-[10px] tabular-nums text-muted-foreground/70">0{index + 1}</span>
            </div>
            <div className="space-y-1">
              <h3 className="text-[15px] font-semibold tracking-tight">{title}</h3>
              <p className="line-clamp-3 text-xs leading-relaxed text-muted-foreground">{description}</p>
            </div>
            <span className="mt-auto flex items-center justify-between border-t border-border/60 pt-3 text-[11px] font-medium text-muted-foreground transition-colors group-hover:text-brand">
              Open studio <ArrowUpRight className="size-3.5" />
            </span>
          </Link>
        );
      })}
      <Link href="/library" className="group flex flex-col gap-4 rounded-2xl border border-dashed border-brand/25 bg-brand-soft/35 p-5 transition-colors hover:border-brand/60 hover:bg-brand-soft/60">
        <span className="flex size-10 items-center justify-center rounded-xl border border-brand/15 bg-card text-brand"><BookOpen className="size-5" /></span>
        <div className="space-y-1">
          <h3 className="text-[15px] font-semibold tracking-tight">A little inspiration</h3>
          <p className="text-xs leading-relaxed text-muted-foreground">Explore ready-to-use prompts for narration, dialogue, and more. Make a good starting point your own.</p>
        </div>
        <span className="mt-auto flex items-center justify-between border-t border-brand/10 pt-3 text-[11px] font-medium text-brand">Browse prompt library <ArrowUpRight className="size-3.5" /></span>
      </Link>
    </div>
  );
}
