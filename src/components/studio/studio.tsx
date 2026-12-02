"use client";

import { ChevronDown, ChevronUp, CircleAlert, Sparkles, Terminal } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { MODE_ICONS } from "@/components/layout/nav-items";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { useDraftsHydrated } from "@/hooks/use-hydrated";
import { useServiceStatus } from "@/hooks/use-service-status";
import { appendBlock, composeSpeakerLine, insertSnippet, setConstraintHeader } from "@/lib/prompt/compose";
import { estimateSpeech } from "@/lib/prompt/lint";
import { MAX_REFERENCE_AUDIOS } from "@/lib/seed-audio/constants";
import { MODE_DEFINITIONS, type StudioMode } from "@/lib/seed-audio/modes";
import type { AudioConfig } from "@/lib/seed-audio/schemas";
import { useDraftStore } from "@/stores/draft";
import { selectRunningCount, useJobsStore, type Job } from "@/stores/jobs";
import { usePreferencesStore } from "@/stores/preferences";
import { EMPTY_DRAFT, useStudioDraftsStore } from "@/stores/studio-drafts";
import { AudioSettings } from "./audio-settings";
import { PromptEditor } from "./prompt-editor";
import { PromptInsights } from "./prompt-insights";
import { PromptPicker } from "./prompt-picker";
import { PromptToolkit } from "./prompt-toolkit";
import { ReferenceAudioField } from "./reference-audio-field";
import { MuxOption } from "./mux-option";
import { OutputOptions } from "./output-options";
import { ReferenceImageField } from "./reference-image-field";
import { RequestPreview } from "./request-preview";
import { EmptyResults, JobCard } from "./run-results";
import { SavePromptDialog } from "./save-prompt-dialog";
import { clipLimits, EMPTY_FORM, validateStudioForm, visibleErrors, type StudioFormState } from "./studio-state";
import { TimelineBuilder } from "./timeline-builder";
import { TranslationFields } from "./translation-fields";
import { VideoSourceField } from "./video-source-field";

const MAX_TAKES = 4;
const TIMELINE_MODES: StudioMode[] = ["text-to-audio", "reference-voice", "video-to-audio"];

function StudioSkeleton() {
  return (
    <div className="space-y-8">
      <Skeleton className="h-14 w-72" />
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_280px]">
        <Skeleton className="h-96 w-full rounded-xl" />
        <Skeleton className="h-96 w-full rounded-xl" />
      </div>
    </div>
  );
}

export function Studio({ mode }: { mode: StudioMode }) {
  const hydrated = useDraftsHydrated();
  return hydrated ? <StudioWorkspace key={mode} mode={mode} /> : <StudioSkeleton />;
}

function initialForm(mode: StudioMode): StudioFormState {
  const saved = useStudioDraftsStore.getState().drafts[mode] ?? EMPTY_DRAFT;
  const handoff = useDraftStore.getState().draft;
  return {
    ...EMPTY_FORM,
    prompt: handoff?.mode === mode ? handoff.prompt : saved.prompt,
    videoSource: saved.videoSource,
    targetLanguage: saved.targetLanguage,
    glossaries: saved.glossaries,
    customSubtitleUrl: saved.customSubtitleUrl ?? "",
    dialogueEnhancement: saved.dialogueEnhancement ?? "off",
    include: saved.include ?? (mode === "video-translation" ? ["subtitles.srt", "subtitles_source.srt"] : mode === "video-to-audio" ? ["subtitles.srt"] : []),
    muxVideo: saved.muxVideo ?? false,
    takes: saved.takes,
  };
}

function StudioWorkspace({ mode }: { mode: StudioMode }) {
  const definition = MODE_DEFINITIONS[mode];
  const Icon = MODE_ICONS[mode];
  const status = useServiceStatus();
  const config = usePreferencesStore((state) => state.config);
  const setConfig = usePreferencesStore((state) => state.setConfig);
  const consumeDraft = useDraftStore((state) => state.consumeDraft);
  const saveDraft = useStudioDraftsStore((state) => state.save);
  const allJobs = useJobsStore((state) => state.jobs);
  const runningCount = useJobsStore(selectRunningCount);
  const submitJob = useJobsStore((state) => state.submit);
  const dismissFinished = useJobsStore((state) => state.dismissFinished);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const pendingCaret = useRef<number | null>(null);

  const [form, setForm] = useState<StudioFormState>(() => initialForm(mode));
  const handoff = useDraftStore((state) => (state.draft?.mode === mode ? state.draft : null));
  const [appliedHandoff, setAppliedHandoff] = useState<number | null>(() => {
    const pending = useDraftStore.getState().draft;
    return pending?.mode === mode ? pending.nonce : null;
  });
  if (handoff && handoff.nonce !== appliedHandoff) {
    setAppliedHandoff(handoff.nonce);
    setForm((previous) => ({ ...previous, prompt: handoff.prompt }));
  }
  const [attempted, setAttempted] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [toolkitOpen, setToolkitOpen] = useState(false);
  const [timelineOpen, setTimelineOpen] = useState(false);
  const [saveOpen, setSaveOpen] = useState(false);
  const [developerOpen, setDeveloperOpen] = useState(false);

  const jobs = useMemo(() => allJobs.filter((job) => job.mode === mode), [allJobs, mode]);
  const finishedCount = jobs.filter((job) => job.status !== "running").length;
  const patchForm = useCallback((patch: Partial<StudioFormState>) => setForm((previous) => ({ ...previous, ...patch })), []);

  useEffect(() => {
    const consumed = consumeDraft(mode);
    if (consumed?.config) usePreferencesStore.getState().setConfig(consumed.config);
  }, [consumeDraft, mode, appliedHandoff]);

  useEffect(() => {
    const timer = setTimeout(
      () =>
        saveDraft(mode, {
          prompt: form.prompt,
          videoSource: form.videoFile ? "" : form.videoSource,
          targetLanguage: form.targetLanguage,
          glossaries: form.glossaries,
          customSubtitleUrl: form.customSubtitleUrl,
          dialogueEnhancement: form.dialogueEnhancement,
          include: form.include,
          muxVideo: form.muxVideo,
          takes: form.takes,
        }),
      400,
    );
    return () => clearTimeout(timer);
  }, [form, mode, saveDraft]);

  const maxRequestBytes = status.data?.maxRequestBytes;
  const requestLimits = useMemo(() => (maxRequestBytes ? { maxRequestBytes } : undefined), [maxRequestBytes]);
  const validation = useMemo(() => validateStudioForm(mode, form, config, requestLimits), [mode, form, config, requestLimits]);
  const errors = useMemo(() => (validation.ok ? {} : visibleErrors(validation.errors, form, attempted)), [validation, form, attempted]);
  const previewRequest = developerOpen && validation.ok ? validation.request : null;
  const limits = clipLimits(mode);

  useLayoutEffect(() => {
    const caret = pendingCaret.current;
    if (caret === null) return;
    pendingCaret.current = null;
    textareaRef.current?.focus();
    textareaRef.current?.setSelectionRange(caret, caret);
  }, [form.prompt]);

  const speechSeconds = useMemo(() => estimateSpeech(form.prompt)?.seconds ?? null, [form.prompt]);

  const withCaret = (updater: (value: string, start: number, end: number) => { text: string; caret: number }) => {
    const textarea = textareaRef.current;
    const start = textarea?.selectionStart ?? form.prompt.length;
    const end = textarea?.selectionEnd ?? form.prompt.length;
    const { text, caret } = updater(form.prompt, start, end);
    pendingCaret.current = caret;
    patchForm({ prompt: text });
  };

  const insertText = (snippet: string) => withCaret((value, start, end) => insertSnippet(value, snippet, start, end));

  const insertTag = (tag: string, label?: string) => {
    if (!label?.trim()) {
      insertText(tag);
      return;
    }
    const { snippet, caretFromEnd } = composeSpeakerLine(label, tag);
    withCaret((value, start, end) => {
      const inserted = insertSnippet(value, snippet, start, end);
      return { ...inserted, caret: inserted.caret - caretFromEnd };
    });
  };

  const submit = () => {
    const result = validateStudioForm(mode, form, config, requestLimits);
    if (!result.ok) {
      setAttempted(true);
      toast.error("Check the highlighted fields");
      return;
    }
    submitJob({ request: result.request, title: definition.title, takes: form.takes, videoFile: definition.referenceVideo !== "none" ? form.videoFile ?? undefined : undefined, muxVideo: mode === "video-translation" && form.muxVideo && status.data?.ffmpeg !== false });
  };

  const reuse = (job: Job) => {
    const request = job.request;
    if (request.mode !== "video-translation") patchForm({ prompt: request.prompt });
    else patchForm({
      videoSource: typeof request.video === "string" ? request.video : "",
      videoFile: job.videoFile ?? null,
      targetLanguage: request.targetLanguage,
      glossaries: request.glossaries.map((row) => ({ ...row, id: crypto.randomUUID() })),
      customSubtitleUrl: request.customSubtitle?.url ?? "",
      dialogueEnhancement: request.dialogueEnhancement ?? "off",
    });
    if (request.mode === "video-to-audio") patchForm({
      videoSource: typeof request.referenceVideo === "string" ? request.referenceVideo : "",
      videoFile: job.videoFile ?? null,
    });
    patchForm({ include: request.include ?? [] });
    setConfig(request.config);
    window.scrollTo({ top: 0, behavior: "smooth" });
    toast.success("Settings restored");
  };

  const handleConfigChange = (next: AudioConfig) => setConfig(next);

  const notConfigured = status.data?.configured === false;
  const clipCount = form.referenceAudios.length;

  return (
    <div className="space-y-8">
      <header className="flex items-start gap-4">
        <div className="flex items-start gap-4">
          <span className="flex size-12 shrink-0 items-center justify-center rounded-2xl border border-brand/15 bg-card text-brand shadow-[var(--shadow-panel)]">
            <Icon className="size-5" strokeWidth={1.7} />
          </span>
          <div>
            <h1 className="text-2xl font-semibold tracking-[-0.035em] sm:text-3xl">{definition.title}</h1>
            <p className="mt-2 max-w-xl text-sm leading-relaxed text-muted-foreground">{definition.description}</p>
          </div>
        </div>
      </header>

      {notConfigured ? (
        <Alert>
          <CircleAlert />
          <AlertTitle>The server is not configured</AlertTitle>
          <AlertDescription>
            Add your ModelArk key as ARK_API_KEY to <code className="font-mono text-xs">.env.local</code> and restart the server.
          </AlertDescription>
        </Alert>
      ) : null}

      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_280px]">
        <div className="min-w-0 space-y-6">
          <Card>
            <CardContent className="space-y-7">
              {definition.usesPrompt ? (
                <div className="space-y-3">
                  <PromptEditor
                    label={definition.promptLabel}
                    placeholder={definition.promptPlaceholder}
                    value={form.prompt}
                    error={errors.prompt}
                    speechSeconds={speechSeconds}
                    showTimeline={TIMELINE_MODES.includes(mode)}
                    textareaRef={textareaRef}
                    onChange={(prompt) => patchForm({ prompt })}
                    onSubmit={submit}
                    onOpenLibrary={() => setPickerOpen(true)}
                    onOpenToolkit={() => setToolkitOpen(true)}
                    onOpenTimeline={() => setTimelineOpen(true)}
                    onSave={() => setSaveOpen(true)}
                  />
                  <PromptInsights prompt={form.prompt} mode={mode} clipCount={clipCount} onFix={(prompt) => patchForm({ prompt })} />
                </div>
              ) : null}

              {definition.referenceImage ? (
                <ReferenceImageField value={form.referenceImage} error={errors.image} onChange={(referenceImage) => patchForm({ referenceImage })} />
              ) : null}

              {definition.referenceVideo !== "none" ? (
                <VideoSourceField
                  label={mode === "video-translation" ? "Source video" : "Reference video"}
                  value={form.videoSource}
                  file={form.videoFile}
                  error={errors.video}
                  onChange={(videoSource) => patchForm({ videoSource, videoFile: null })}
                  onFileChange={(videoFile) => patchForm({ videoFile, videoSource: "" })}
                />
              ) : null}

              {definition.referenceAudio !== "none" ? (
                <ReferenceAudioField
                  title={definition.singleAudio ? "Audio to separate" : definition.referenceAudio === "optional" ? "Reference audio (optional)" : "Reference audio"}
                  description={
                    definition.singleAudio
                      ? "One wav or mp3 file, 2-360 seconds, up to 90 MB by URL or 15 MB when uploaded."
                      : "Voices to imitate. Tag them in your script as @Audio1, @Audio2 in this order."
                  }
                  items={form.referenceAudios}
                  maxItems={definition.singleAudio ? 1 : MAX_REFERENCE_AUDIOS}
                  minSeconds={limits.min}
                  maxSeconds={limits.max}
                  clipErrors={errors.clips}
                  showTags={!definition.singleAudio && definition.usesPrompt}
                  error={errors.audios}
                  onChange={(referenceAudios) => patchForm({ referenceAudios })}
                  onInsertTag={insertTag}
                />
              ) : null}

              {mode === "video-translation" ? (
                <TranslationFields
                  targetLanguage={form.targetLanguage}
                  glossaries={form.glossaries}
                  customSubtitleUrl={form.customSubtitleUrl}
                  dialogueEnhancement={form.dialogueEnhancement}
                  subtitleError={errors.customSubtitle}
                  enhancementError={errors.dialogueEnhancement}
                  targetError={errors.targetLanguage}
                  glossaryError={errors.glossaries}
                  glossaryRowErrors={errors.glossaryRows}
                  onTargetChange={(targetLanguage) => patchForm({ targetLanguage })}
                  onGlossariesChange={(glossaries) => patchForm({ glossaries })}
                  onSubtitleChange={(customSubtitleUrl) => patchForm({ customSubtitleUrl })}
                  onEnhancementChange={(dialogueEnhancement) => patchForm({ dialogueEnhancement })}
                />
              ) : null}

              <OutputOptions mode={mode} value={form.include} error={errors.include} onChange={(include) => patchForm({ include })} />

              {mode === "video-translation" ? (
                <MuxOption checked={form.muxVideo} available={status.data?.ffmpeg} error={errors.mux} onChange={(muxVideo) => patchForm({ muxVideo })} />
              ) : null}

              <div className="space-y-3 border-t pt-4">
                <button type="button" onClick={() => setDeveloperOpen((value) => !value)} aria-expanded={developerOpen} className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground">
                  <Terminal className="size-3.5" /> Developer tools {developerOpen ? <ChevronUp className="size-3.5" /> : <ChevronDown className="size-3.5" />}
                </button>
                {developerOpen ? <RequestPreview request={previewRequest} /> : null}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-4 border-t pt-5">
                <p className="max-w-52 text-[11px] leading-relaxed text-muted-foreground">
                  {definition.usesPrompt ? "Press Ctrl/Cmd + Enter to generate. " : ""}
                  {runningCount > 0 ? `${runningCount} running.` : ""}
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <Select value={String(form.takes)} onValueChange={(value) => patchForm({ takes: Number(value) })}>
                    <SelectTrigger size="sm" className="w-28" aria-label="Number of takes">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {Array.from({ length: MAX_TAKES }, (_, index) => index + 1).map((count) => (
                        <SelectItem key={count} value={String(count)}>
                          {count} {count === 1 ? "take" : "takes"}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Button type="button" size="lg" className="min-w-36 rounded-xl px-5" onClick={submit} disabled={notConfigured}>
                    <Sparkles />
                    {form.takes > 1 ? `Generate ${form.takes} takes` : "Generate"}
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>

          <section className="space-y-4" aria-live="polite">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold tracking-tight">Your results</h2>
              {finishedCount > 1 ? (
                <Button type="button" variant="ghost" size="xs" onClick={() => dismissFinished(mode)}>
                  Clear finished ({finishedCount})
                </Button>
              ) : <span className="text-[11px] text-muted-foreground">Saved in this browser</span>}
            </div>
            {jobs.map((job) => (
              <JobCard key={job.id} job={job} onReuse={reuse} />
            ))}
            {jobs.length === 0 ? <EmptyResults /> : null}
          </section>
        </div>

        <aside className="xl:sticky xl:top-24">
          <Card>
            <CardContent>
              <AudioSettings config={config} error={errors.config} onChange={handleConfigChange} />
            </CardContent>
          </Card>
        </aside>
      </div>

      <PromptPicker
        mode={mode}
        open={pickerOpen}
        onOpenChange={setPickerOpen}
        onSelect={(entry) => {
          patchForm({ prompt: entry.prompt });
          setPickerOpen(false);
          if (entry.referenceClips) toast.info(`This example expects ${entry.referenceClips} reference clip${entry.referenceClips > 1 ? "s" : ""}.`);
        }}
        onSelectSaved={(saved) => {
          patchForm({ prompt: saved.prompt });
          setPickerOpen(false);
        }}
      />
      <PromptToolkit
        mode={mode}
        prompt={form.prompt}
        open={toolkitOpen}
        onOpenChange={setToolkitOpen}
        insert={insertText}
        append={(block) => patchForm({ prompt: appendBlock(form.prompt, block) })}
        replace={(text) => {
          patchForm({ prompt: text });
          setToolkitOpen(false);
        }}
        setConstraints={(header) => patchForm({ prompt: setConstraintHeader(form.prompt, header) })}
      />
      <TimelineBuilder
        open={timelineOpen}
        onOpenChange={setTimelineOpen}
        mode={mode}
        clipCount={clipCount}
        onInsert={(script, replace) => {
          patchForm({ prompt: replace ? script : appendBlock(form.prompt, script) });
          setTimelineOpen(false);
          toast.success(replace ? "Prompt replaced with the timeline script" : "Timeline script appended");
        }}
      />
      <SavePromptDialog open={saveOpen} onOpenChange={setSaveOpen} prompt={form.prompt} mode={mode} />
    </div>
  );
}
