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

describe("video upload transport", () => {
  const localRequest = { mode: "video-translation" as const, video: { type: "upload" as const }, targetLanguage: "en" };
  const file = new File(["video"], "clip.mp4", { type: "video/mp4" });

  it("sends multipart metadata and the original File without serializing its bytes", async () => {
    vi.mocked(http.get).mockResolvedValue({ data: new Blob(["audio"]) });
    const controller = new AbortController();
    await generateAudio(localRequest, controller.signal, file);
    const body = vi.mocked(http.post).mock.calls[0][1] as FormData;
    expect(JSON.parse(String(body.get("request")))).toEqual(localRequest);
    expect(await (body.get("video") as File).text()).toBe("video");
    expect(vi.mocked(http.post).mock.calls[0][2]).toMatchObject({ signal: controller.signal });
  });

  it("preserves JSON URL requests", async () => {
    vi.mocked(http.get).mockResolvedValue({ data: new Blob(["audio"]) });
    const urlRequest = { ...localRequest, video: "https://x.test/v.mp4" };
    await generateAudio(urlRequest);
    expect(vi.mocked(http.post).mock.calls[0][1]).toEqual(urlRequest);
  });

  it("rejects missing files, conflicting sources, and combined oversized inputs before posting", async () => {
    await expect(generateAudio(localRequest)).rejects.toThrow(/file or a URL/);
    await expect(generateAudio({ ...localRequest, video: "https://x.test/v.mp4" }, undefined, file)).rejects.toThrow(/file or a URL/);
    const large = new File([new Uint8Array(4_000_000)], "v.mp4");
    await expect(generateAudio({ mode: "video-to-audio", prompt: "Hi", referenceVideo: { type: "upload" }, referenceAudios: ["A".repeat(600_000)] }, undefined, large)).rejects.toThrow(/upload limit/);
    expect(http.post).not.toHaveBeenCalled();
  });
});
