import type { Metadata } from "next";
import { PromptLibrary } from "@/components/library/prompt-library";

export const metadata: Metadata = { title: "Prompt Library" };

export default function Page() {
  return (
    <div className="space-y-8">
      <header>
        <h1 className="text-2xl font-semibold tracking-[-0.035em] sm:text-3xl">Prompt Library</h1>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted-foreground">
          Proven structures for voice-overs, dialogue, timeline scripts, reference voices and dubbing. Open one in the studio and make it your own.
        </p>
      </header>
      <PromptLibrary />
    </div>
  );
}
