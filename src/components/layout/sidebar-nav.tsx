"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { BytePlusLogo } from "@/components/brand/byteplus-logo";
import { MODE_DEFINITIONS, STUDIO_MODES } from "@/lib/seed-audio/modes";
import { cn } from "@/lib/utils";
import { HOME_ITEM, MODE_HREFS, MODE_ICONS, RESOURCE_ITEMS, type NavItem } from "./nav-items";
import { JobsIndicator } from "./jobs-indicator";
import { ServiceStatus } from "./service-status";
import { ThemeToggle } from "./theme-toggle";

const CREATE_ITEMS: NavItem[] = STUDIO_MODES.map((mode) => ({
  href: MODE_HREFS[mode],
  label: MODE_DEFINITIONS[mode].navLabel,
  icon: MODE_ICONS[mode],
}));

function NavSection({ title, items, onNavigate }: { title?: string; items: NavItem[]; onNavigate?: () => void }) {
  const pathname = usePathname();
  return (
    <div className="space-y-1.5">
      {title ? (
        <p className="px-3 pb-2 text-[10px] font-semibold tracking-[0.16em] text-muted-foreground uppercase">{title}</p>
      ) : null}
      {items.map(({ href, label, icon: Icon }) => {
        const active = href === "/" ? pathname === "/" : pathname.startsWith(href);
        return (
          <Link
            key={href}
            href={href}
            onClick={onNavigate}
            aria-current={active ? "page" : undefined}
            className={cn(
              "group relative flex min-h-11 items-center gap-3 rounded-xl border px-3 py-2.5 text-[13px] font-medium transition-colors",
              active ? "border-brand/15 bg-sidebar-accent text-sidebar-accent-foreground shadow-[var(--shadow-control)]" : "border-transparent text-muted-foreground hover:bg-muted/70 hover:text-foreground",
            )}
          >
            <Icon className={cn("size-4 shrink-0", active && "text-brand")} />
            {label}
            {active ? <span className="ml-auto size-1.5 rounded-full bg-brand" aria-hidden /> : null}
          </Link>
        );
      })}
    </div>
  );
}

export function SidebarNav({ onNavigate }: { onNavigate?: () => void }) {
  return (
    <div className="flex h-full flex-col gap-7 p-4 pt-7">
      <Link href="/" onClick={onNavigate} className="flex flex-col gap-5 px-3" aria-label="Seed Audio Studio home">
        <BytePlusLogo className="h-5" />
        <span className="leading-tight">
          <span className="block text-[17px] font-semibold tracking-tight">Seed Audio Studio</span>
          <span className="mt-1.5 block text-[11px] text-muted-foreground">Your sound, reimagined.</span>
        </span>
      </Link>
      <nav className="flex min-h-0 flex-1 flex-col gap-7 overflow-y-auto" aria-label="Main">
        <NavSection items={[HOME_ITEM]} onNavigate={onNavigate} />
        <NavSection title="Create" items={CREATE_ITEMS} onNavigate={onNavigate} />
        <NavSection title="Resources" items={RESOURCE_ITEMS} onNavigate={onNavigate} />
      </nav>
      <JobsIndicator onNavigate={onNavigate} />
      <div className="flex items-center gap-1 border-t pt-4">
        <ServiceStatus className="min-w-0 flex-1" />
        <ThemeToggle />
      </div>
    </div>
  );
}
