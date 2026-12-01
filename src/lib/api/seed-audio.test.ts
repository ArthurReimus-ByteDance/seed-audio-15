import { beforeEach, describe, expect, it, vi } from "vitest";
import { http, RequestCancelled } from "./http";
import { generateAudio } from "./seed-audio";

vi.mock("./http", async (importOriginal) => ({
  ...await importOriginal<object>(),
  http: { get: vi.fn(), post: vi.fn() },
}));

const response = {
  id: "result", model: "dola-seed-audio-1-5-261128", created: 1, outputFormat: "wav", usage: null, raw: {},
  audios: [{ url: "/api/audio?src=audio" }],
  artifacts: [{ kind: "subtitles", format: "srt", url: "/api/audio?src=srt" }],
};
const request = { mode: "text-to-audio" as const, prompt: "Hello" };

beforeEach(() => {
  vi.mocked(http.post).mockReset().mockResolvedValue({ data: response });
  vi.mocked(http.get).mockReset();
});

describe("generateAudio outputs", () => {
  it("downloads audio and SRT for durable browser storage", async () => {
    vi.mocked(http.get).mockImplementation(async (url) => ({ data: new Blob([String(url)]) }));
    const result = await generateAudio(request);
    expect(result.tracks[0].blob).toBeInstanceOf(Blob);
    expect(await result.artifacts?.[0].blob?.text()).toBe("/api/audio?src=srt");
  });

  it("preserves playable audio when an optional subtitle download fails", async () => {
    vi.mocked(http.get).mockResolvedValueOnce({ data: new Blob(["audio"]) }).mockRejectedValueOnce(new Error("expired"));
    const result = await generateAudio(request);
    expect(result.tracks).toHaveLength(1);
    expect(result.artifacts?.[0].blob).toBeUndefined();
    expect(result.warnings?.join(" ")).toContain("Subtitles SRT");
  });

  it("still cancels the request during subtitle downloading", async () => {
    vi.mocked(http.get).mockResolvedValueOnce({ data: new Blob(["audio"]) }).mockRejectedValueOnce({ __CANCEL__: true });
    await expect(generateAudio(request)).rejects.toBeInstanceOf(RequestCancelled);
  });

  it("supports previous responses without artifacts", async () => {
    vi.mocked(http.post).mockResolvedValue({ data: { ...response, artifacts: undefined } });
    vi.mocked(http.get).mockResolvedValue({ data: new Blob(["audio"]) });
    expect((await generateAudio(request)).artifacts).toEqual([]);
  });
});
