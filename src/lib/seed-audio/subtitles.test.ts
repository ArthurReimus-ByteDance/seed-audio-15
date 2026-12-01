import { describe, expect, it } from "vitest";
import { buildUpstreamPayload } from "./payload";
import { generateRequestSchema } from "./schemas";

const dubbing = { mode: "video-translation", video: "https://media.example.com/source.mp4", targetLanguage: "fr" };
const customSubtitle = { format: "srt", url: "https://media.example.com/target.srt?signature=test" };

describe("subtitle requests", () => {
  it("maps custom SRT, enhancement and requested outputs without adding a text prompt", () => {
    const request = generateRequestSchema.parse({
      ...dubbing,
      customSubtitle,
      dialogueEnhancement: "medium",
      include: ["video_url", "subtitles.srt", "subtitles.jsonl", "subtitles_source.srt", "subtitles_source.jsonl"],
    });
    const payload = buildUpstreamPayload("dola-seed-audio-1-5-261128", request);
    expect(payload.dubbing_config).toEqual({
      target_language: "fr",
      custom_subtitle: customSubtitle,
      dialogue_enhancement: "medium",
    });
    expect(payload.include).toEqual(request.include);
    expect(payload.content).toEqual([{ type: "video_url", video_url: { url: dubbing.video }, role: "dubbing_video" }]);
  });

  it("rejects SRT and glossary together", () => {
    const result = generateRequestSchema.safeParse({ ...dubbing, customSubtitle, glossaries: [{ source: "Hello", target: "Bonjour" }] });
    expect(result.success).toBe(false);
    if (!result.success) expect(result.error.issues[0].path).toEqual(["customSubtitle"]);
  });

  it.each(["", " ", "file:///tmp/subtitles.srt", "data:text/plain;base64,AAAA", "javascript:alert(1)", "https://user:pass@example.com/subtitles.srt", "https://"])(
    "rejects invalid SRT URL %s",
    (url) => expect(generateRequestSchema.safeParse({ ...dubbing, customSubtitle: { format: "srt", url } }).success).toBe(false),
  );

  it.each(["vtt", "jsonl", "", null])("rejects unsupported custom subtitle format %s", (format) => {
    expect(generateRequestSchema.safeParse({ ...dubbing, customSubtitle: { ...customSubtitle, format } }).success).toBe(false);
  });

  it("rejects invalid enhancement and include options", () => {
    expect(generateRequestSchema.safeParse({ ...dubbing, dialogueEnhancement: "maximum" }).success).toBe(false);
    expect(generateRequestSchema.safeParse({ ...dubbing, include: ["subtitles.vtt"] }).success).toBe(false);
  });

  it("allows SRT outputs for reference video but not source-language subtitles", () => {
    const video = { mode: "video-to-audio", prompt: 'Say "Hello"', referenceVideo: dubbing.video };
    expect(buildUpstreamPayload("model", generateRequestSchema.parse({ ...video, include: ["subtitles.srt"] })).include).toEqual(["subtitles.srt"]);
    expect(generateRequestSchema.safeParse({ ...video, include: ["subtitles_source.srt"] }).success).toBe(false);
  });

  it("rejects video output without a video and subtitles for stem separation", () => {
    expect(generateRequestSchema.safeParse({ mode: "text-to-audio", prompt: "Hello", include: ["video_url"] }).success).toBe(false);
    expect(generateRequestSchema.safeParse({ mode: "stem-separation", prompt: "Separate", audio: "https://x.test/audio.wav", include: ["subtitles.srt"] }).success).toBe(false);
  });

  it("keeps an empty output selection out of the payload", () => {
    expect(buildUpstreamPayload("model", generateRequestSchema.parse({ ...dubbing, include: [] }))).not.toHaveProperty("include");
  });
});
