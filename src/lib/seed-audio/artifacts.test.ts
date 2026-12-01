import { describe, expect, it } from "vitest";
import { normalizeArtifacts } from "./artifacts";

const proxy = (url: string) => `/api/audio?src=${encodeURIComponent(url)}`;
const url = "https://media.volces.com/output.srt?signature=test";

describe("normalizeArtifacts", () => {
  it("preserves and proxies video plus target and source subtitle format maps", () => {
    const result = normalizeArtifacts({
      video_url: "https://media.volces.com/video.mp4",
      subtitles: { srt: url, jsonl: { url: url.replace(".srt", ".jsonl") } },
      subtitles_source: { srt: url },
    }, proxy);
    expect(result.artifacts.map(({ kind, format }) => [kind, format])).toEqual([
      ["video", "mp4"], ["subtitles", "srt"], ["subtitles", "jsonl"], ["subtitles_source", "srt"],
    ]);
    expect(result.content.subtitles).toEqual({ srt: proxy(url), jsonl: { url: proxy(url.replace(".srt", ".jsonl")) } });
    expect(result.artifacts.every((artifact) => artifact.url.startsWith("/api/audio?src="))).toBe(true);
    expect(result.warnings).toEqual([]);
  });

  it("supports subtitle file lists with format and URL", () => {
    const result = normalizeArtifacts({ subtitles: [{ format: "srt", url }] }, proxy);
    expect(result.artifacts).toEqual([{ kind: "subtitles", format: "srt", url: proxy(url) }]);
    expect(result.content.subtitles).toEqual([{ format: "srt", url: proxy(url) }]);
  });

  it("handles older audio-only results", () => {
    expect(normalizeArtifacts({ audios: [{ url }] }, proxy)).toEqual({
      content: { audios: [{ url }] }, artifacts: [], warnings: [],
    });
  });

  it.each([null, "", 42, { srt: "javascript:alert(1)" }, { srt: { url: "" } }, [{ format: "srt", url: "file:///tmp/file" }]])(
    "keeps invalid optional subtitle outputs from failing the audio result: %j",
    (subtitles) => {
      const result = normalizeArtifacts({ subtitles }, proxy);
      expect(result.artifacts).toEqual([]);
      expect(result.warnings.length).toBeGreaterThan(0);
    },
  );

  it("reports requested files that were not returned", () => {
    const result = normalizeArtifacts({}, proxy, ["subtitles.srt", "subtitles_source.srt"]);
    expect(result.warnings).toEqual([
      "Seed Audio did not return the requested subtitles.srt output.",
      "Seed Audio did not return the requested subtitles_source.srt output.",
    ]);
  });
});
