import axios from "axios";
import { afterEach, describe, expect, it, vi } from "vitest";
import { callSeedAudio, UpstreamError } from "./upstream";

afterEach(() => vi.restoreAllMocks());

const payload = {
  model: "dola-seed-audio-1-5-261128",
  content: [{ type: "text" as const, text: "Hello" }],
  include: ["subtitles.srt" as const],
};
const proxy = (url: string) => `/api/audio?src=${encodeURIComponent(url)}`;

describe("ModelArk response handling", () => {
  it("authenticates server-side and preserves requested subtitle outputs in result and raw response", async () => {
    const url = "https://cdn.volces.com/subtitles.srt";
    const post = vi.spyOn(axios, "post").mockResolvedValue({
      data: { id: "result", model: payload.model, content: { audios: [{ url: "https://cdn.volces.com/audio.wav" }], subtitles: { srt: url } } },
    });
    const result = await callSeedAudio("https://ark.example.com/generate", "test-key", payload, proxy);
    expect(post).toHaveBeenCalledWith("https://ark.example.com/generate", payload, expect.objectContaining({
      headers: { Authorization: "Bearer test-key", "Content-Type": "application/json" },
    }));
    expect(result.artifacts).toEqual([{ kind: "subtitles", format: "srt", url: proxy(url) }]);
    expect(result.raw.content).toMatchObject({ subtitles: { srt: proxy(url) } });
    expect(JSON.stringify(result)).not.toContain("test-key");
  });

  it("keeps audio usable when requested subtitles are missing", async () => {
    vi.spyOn(axios, "post").mockResolvedValue({ data: { content: { audios: [{ url: "https://cdn.volces.com/audio.wav" }] } } });
    const result = await callSeedAudio("https://ark.example.com/generate", "test-key", payload, proxy);
    expect(result.audios).toHaveLength(1);
    expect(result.warnings).toEqual(["Seed Audio did not return the requested subtitles.srt output."]);
  });

  it("rejects malformed audio responses even if subtitles are present", async () => {
    vi.spyOn(axios, "post").mockResolvedValue({ data: { content: { subtitles: { srt: "https://cdn.volces.com/subtitles.srt" } } } });
    await expect(callSeedAudio("https://ark.example.com/generate", "test-key", payload, proxy)).rejects.toBeInstanceOf(UpstreamError);
  });
});
