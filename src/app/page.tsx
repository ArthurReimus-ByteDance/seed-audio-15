import Link from "next/link";
import { ArrowRight, AudioLines, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ModeGrid } from "@/components/home/mode-grid";
import { RecentGenerations } from "@/components/home/recent-generations";

export default function Home() {
  return (
    <div className="space-y-9 sm:space-y-11">
      <section className="studio-hero relative isolate grid overflow-hidden rounded-3xl border border-white/10 text-white shadow-[0_16px_48px_#14284412] xl:grid-cols-[1.25fr_1fr]">
        <div className="relative z-10 px-6 py-9 sm:px-9 sm:py-11">
          <p className="mb-5 inline-flex items-center gap-2 rounded-full border border-blue-200/20 bg-white/5 px-3 py-1.5 text-[11px] font-medium tracking-wide text-blue-100">
            <Sparkles className="size-3.5" /> Powered by Seed Audio 1.5
          </p>
          <h1 className="max-w-lg text-3xl leading-[1.15] font-semibold tracking-[-0.04em] text-balance sm:text-[42px]">Make something<br className="hidden sm:block" /> worth hearing.</h1>
          <p className="mt-4 max-w-md text-sm leading-relaxed text-blue-100/80">
            From the first line to the final mix. Create expressive voices, shape soundscapes, and give every video a voice.
          </p>
          <div className="mt-7 flex flex-wrap items-center gap-x-5 gap-y-3">
            <Button asChild size="lg" className="bg-white text-[#192c49] hover:bg-blue-50">
              <Link href="/studio/text-to-audio">Start creating <ArrowRight /></Link>
            </Button>
            <Link href="/library" className="text-xs font-medium text-blue-100 underline-offset-4 transition-colors hover:text-white hover:underline">Explore prompts</Link>
          </div>
        </div>
        <div className="studio-spectrum relative hidden min-w-0 flex-col justify-center border-l border-white/10 px-8 xl:flex" aria-hidden>
          <div className="flex items-center gap-2 text-[10px] font-medium tracking-[0.2em] text-blue-200/80 uppercase">
            <AudioLines className="size-4" /> A world of sound
          </div>
          <div className="my-7 flex h-32 items-center justify-center gap-1">
            {Array.from({ length: 48 }, (_, index) => (
              <span
                key={index}
                className="min-w-0 flex-1 rounded-full bg-gradient-to-t from-blue-500/40 via-blue-300 to-cyan-100/90"
                style={{ height: `${12 + ((index * 37 + index * index * 13) % 88)}%`, opacity: 0.4 + (index % 7) * 0.1 }}
              />
            ))}
          </div>
          <div className="flex gap-2">
            {["Voice", "Dialogue", "Video"].map((label) => <span key={label} className="rounded-md border border-white/10 bg-white/5 px-3 py-1 text-[10px] tracking-wide text-blue-100/80">{label}</span>)}
          </div>
        </div>
      </section>

      <section className="space-y-4">
        <div>
          <h2 className="text-lg font-semibold tracking-tight">Choose your starting point</h2>
          <p className="mt-1 text-xs text-muted-foreground">Your idea. The right tools to bring it to life.</p>
        </div>
        <ModeGrid />
      </section>

      <section className="space-y-4">
        <div className="flex items-end justify-between">
          <h2 className="text-lg font-semibold tracking-tight">Recent generations</h2>
          <Link href="/history" className="flex items-center gap-1.5 text-xs font-medium text-brand underline-offset-4 hover:underline">
            View history <ArrowRight className="size-3.5" />
          </Link>
        </div>
        <RecentGenerations />
      </section>
    </div>
  );
}
