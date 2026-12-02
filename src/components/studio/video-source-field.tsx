"use client";

import { Clapperboard, Loader2, Upload, X } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatBytes } from "@/lib/format";
import { describeVideoDurationProblem, describeVideoFileProblem, hasVideoContainer, readVideoDuration } from "@/lib/video-files";

type VideoSourceFieldProps = {
  label: string;
  value: string;
  file: File | null;
  error?: string;
  disabled?: boolean;
  onChange: (value: string) => void;
  onFileChange: (file: File | null) => void;
};

export function VideoSourceField({ label, value, file, error, disabled, onChange, onFileChange }: VideoSourceFieldProps) {
  const sourceId = useId();
  const input = useRef<HTMLInputElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const selection = useRef(0);
  const [checking, setChecking] = useState(false);
  const [fileError, setFileError] = useState<string | null>(null);
  const previewable = Boolean(file) || /^https?:\/\//.test(value.trim());
  useEffect(() => {
    const source = file ? URL.createObjectURL(file) : value.trim();
    if (video.current) video.current.src = source;
    return () => { if (file) URL.revokeObjectURL(source); };
  }, [file, value]);
  const select = async (candidate: File) => {
    const token = ++selection.current;
    setChecking(true);
    setFileError(null);
    let source: string | null = null;
    try {
      const problem = describeVideoFileProblem(candidate);
      if (problem) throw new Error(problem);
      if (!(await hasVideoContainer(candidate))) throw new Error("This file is not an MP4 or MOV video.");
      source = URL.createObjectURL(candidate);
      const duration = await readVideoDuration(source);
      if (duration !== null) {
        const problem = describeVideoDurationProblem(duration);
        if (problem) throw new Error(problem);
      }
      if (selection.current !== token) return;
      onFileChange(candidate);
    } catch (error) {
      if (selection.current === token) setFileError(error instanceof Error ? error.message : "Could not read this video.");
    } finally {
      if (source) URL.revokeObjectURL(source);
      if (selection.current === token) setChecking(false);
    }
  };

  return (
    <section className="space-y-2">
      <div>
        <Label htmlFor={sourceId} className="text-sm font-medium">
          {label}
        </Label>
        <p className="text-xs text-muted-foreground">Upload MP4 or MOV up to 4 MB, or use a public http(s) URL or tos:// URI. Videos must be 4-360 s and 480p-1080p. Larger videos: up to 200 MB by URL.</p>
      </div>
      <input ref={input} type="file" accept=".mp4,.mov,video/mp4,video/quicktime" className="sr-only" aria-label="Upload video file" disabled={disabled || checking}
        onChange={(event) => { const candidate = event.target.files?.[0]; event.target.value = ""; if (candidate) void select(candidate); }} />
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="outline" size="sm" disabled={disabled || checking} onClick={() => input.current?.click()}>
          {checking ? <Loader2 className="animate-spin" /> : <Upload />} {checking ? "Checking video..." : file ? "Replace video" : "Upload video"}
        </Button>
        {file ? <>
          <span className="min-w-0 break-all text-xs text-muted-foreground">{file.name} ({formatBytes(file.size)})</span>
          <Button type="button" variant="ghost" size="icon-sm" aria-label="Remove uploaded video" disabled={disabled || checking} onClick={() => { onFileChange(null); setFileError(null); }}><X /></Button>
        </> : <span className="text-xs text-muted-foreground">or paste a URL below</span>}
      </div>
      {file ? <p className="text-xs text-muted-foreground">Uploaded only when you generate. Each take uses a fresh ModelArk file. Local source videos are not saved in drafts or History.</p> : <div className="relative">
        <Clapperboard className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          id={sourceId}
          value={value}
          disabled={disabled || checking}
          placeholder="https://media.example.com/source.mp4"
          className="pl-8"
          aria-invalid={Boolean(error)}
          onChange={(event) => onChange(event.target.value)}
        />
      </div>}
      {error || fileError ? (
        <p className="text-xs text-destructive" role="alert">
          {error ?? fileError}
        </p>
      ) : null}
      {previewable ? <video ref={video} controls preload="metadata" className="aspect-video w-full rounded-xl border bg-black" aria-label="Source video preview" /> : null}
    </section>
  );
}
