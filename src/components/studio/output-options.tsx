"use client";

import { OUTPUT_INCLUDES, type OutputInclude } from "@/lib/seed-audio/constants";
import type { StudioMode } from "@/lib/seed-audio/modes";
import { cn } from "@/lib/utils";

const LABELS: Record<OutputInclude, string> = {
  video_url: "Video MP4",
  "subtitles.srt": "Subtitles SRT",
  "subtitles.jsonl": "Subtitles JSONL",
  "subtitles_source.srt": "Source subtitles SRT",
  "subtitles_source.jsonl": "Source subtitles JSONL",
};

export function OutputOptions({ mode, value, onChange, error }: {
  mode: StudioMode;
  value: OutputInclude[];
  onChange: (value: OutputInclude[]) => void;
  error?: string;
}) {
  if (mode === "stem-separation") return null;
  const options = OUTPUT_INCLUDES.filter((output) => {
    if (output === "video_url") return mode === "video-to-audio" || mode === "video-translation";
    if (output.startsWith("subtitles_source.")) return mode === "video-translation";
    return true;
  });
  return (
    <fieldset className="space-y-3 rounded-xl border border-border/80 bg-muted/20 p-4">
      <legend className="px-1.5 text-xs font-semibold">Additional outputs</legend>
      <p className="text-xs leading-relaxed text-muted-foreground">Request downloadable subtitles or video alongside the audio.</p>
      <div className="flex flex-wrap gap-2">
        {options.map((output) => (
          <label key={output} className={cn(
            "flex min-h-10 cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-xs font-medium transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring/40",
            value.includes(output) ? "border-brand/30 bg-brand-soft text-brand" : "border-border bg-card text-muted-foreground hover:border-brand/30",
          )}>
            <input
              type="checkbox"
              className="size-3.5 accent-primary"
              checked={value.includes(output)}
              onChange={(event) => onChange(event.target.checked ? [...value, output] : value.filter((item) => item !== output))}
            />
            {LABELS[output]}
          </label>
        ))}
      </div>
      {error ? <p className="text-xs text-destructive" role="alert">{error}</p> : null}
    </fieldset>
  );
}
