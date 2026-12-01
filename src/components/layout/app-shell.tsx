"use client";

import { AudioLines, ChevronRight, Menu } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, type ReactNode } from "react";
import { BytePlusMark } from "@/components/brand/byteplus-logo";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { MODE_DEFINITIONS, STUDIO_MODES } from "@/lib/seed-audio/modes";
import { HOME_ITEM, MODE_HREFS, RESOURCE_ITEMS } from "./nav-items";
import { SidebarNav } from "./sidebar-nav";

export function AppShell({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();
  const mode = STUDIO_MODES.find((candidate) => pathname === MODE_HREFS[candidate]);
  const pageTitle = mode ? MODE_DEFINITIONS[mode].title : RESOURCE_ITEMS.find((item) => item.href === pathname)?.label ?? HOME_ITEM.label;

  if (pathname === "/login") return <main className="mx-auto w-full max-w-[1200px] px-4 py-8">{children}</main>;

  return (
    <div className="min-h-screen lg:grid lg:grid-cols-[248px_minmax(0,1fr)]">
      <a href="#main-content" className="fixed top-3 left-3 z-50 -translate-y-24 rounded-lg bg-primary px-4 py-3 text-sm text-primary-foreground focus:translate-y-0">Skip to content</a>
      <aside className="sticky top-0 hidden h-dvh border-r border-sidebar-border bg-sidebar lg:block">
        <SidebarNav />
      </aside>
      <div className="flex min-w-0 flex-col">
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-3 border-b bg-background/90 px-4 backdrop-blur-xl sm:px-8 lg:px-10">
          <div className="flex min-w-0 items-center gap-2 lg:hidden">
            <Button variant="ghost" size="icon" onClick={() => setOpen(true)} aria-label="Open navigation" aria-expanded={open}>
              <Menu className="size-5" />
            </Button>
            <BytePlusMark className="h-4" />
            <span className="truncate text-sm font-semibold tracking-tight">{pageTitle}</span>
          </div>
          <nav aria-label="Breadcrumb" className="hidden items-center gap-2 text-xs lg:flex">
            <Link href="/" className="text-muted-foreground transition-colors hover:text-brand">Workspace</Link>
            <ChevronRight className="size-3 text-muted-foreground/60" aria-hidden />
            <span className="font-medium" aria-current="page">{pageTitle}</span>
          </nav>
          <span className="hidden items-center gap-2 rounded-full border bg-card px-3 py-1.5 text-[11px] font-medium text-muted-foreground sm:flex">
            <AudioLines className="size-3.5 text-brand" /> Seed Audio 1.5
          </span>
        </header>
        <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-[1320px] flex-1 px-4 py-6 outline-none sm:px-8 sm:py-8 lg:px-10 lg:py-10">{children}</main>
      </div>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="left" className="w-[280px] max-w-[85vw] bg-sidebar p-0">
          <SheetTitle className="sr-only">Navigation</SheetTitle>
          <SheetDescription className="sr-only">Browse Seed Audio Studio</SheetDescription>
          <SidebarNav onNavigate={() => setOpen(false)} />
        </SheetContent>
      </Sheet>
    </div>
  );
}
