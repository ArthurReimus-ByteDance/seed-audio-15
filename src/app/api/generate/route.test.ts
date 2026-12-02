import { beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "./route";
import { withUploadedVideo } from "@/server/ark-files";
import { callSeedAudio, UpstreamError } from "@/server/upstream";
import { getLimiter } from "@/server/limiter";
import { getServerEnv } from "@/server/env";

vi.mock("@/server/env", async (original) => ({
  ...await original<object>(),
  getServerEnv: vi.fn(),
}));
vi.mock("@/server/limiter", () => ({ getLimiter: vi.fn() }));
vi.mock("@/server/ark-files", () => ({ withUploadedVideo: vi.fn() }));
vi.mock("@/server/upstream", async (original) => ({
  ...await original<object>(),
  callSeedAudio: vi.fn(),
}));

const local = { mode: "video-translation", video: { type: "upload" }, targetLanguage: "en" };
const file = new File([new Uint8Array([0, 0, 0, 16]), "ftypisom0000"], "source.mp4", { type: "video/mp4" });
const movFile = new File([
  new Uint8Array([0, 0, 0, 32]), "moov",
  new Uint8Array([0, 0, 0, 12]), "mvhd", new Uint8Array(4),
  new Uint8Array([0, 0, 0, 12]), "trak", new Uint8Array(4),
], "source.mov", { type: "video/quicktime" });
const multipart = (metadata: object = local, video: File = file) => {
  const form = new FormData();
  form.append("request", JSON.stringify(metadata));
  form.append("video", video);
  return new Request("http://localhost/api/generate", { method: "POST", body: form });
};
const json = (body: object) => new Request("http://localhost/api/generate", {
  method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" },
});

beforeEach(() => {
  vi.mocked(getServerEnv).mockReturnValue({
    apiKey: "test-key", model: "test-model", endpoint: "https://ark.ap-southeast.bytepluses.com/api/v3/contents/generations",
    maxConcurrency: 2, audioHostSuffixes: [],
  });
  vi.mocked(getLimiter).mockReturnValue({ run: async (task: () => Promise<unknown>) => task() } as never);
  vi.mocked(withUploadedVideo).mockReset().mockImplementation(async (_endpoint, _key, _file, generate) => generate("https://files.test/v.mp4?sig=temporary"));
  vi.mocked(callSeedAudio).mockReset().mockResolvedValue({ audios: [] } as never);
});

describe("video generation route", () => {
  it("resolves Files URL after the queue and sends the correct dubbing role without text", async () => {
    let release: (() => Promise<unknown>) | undefined;
    vi.mocked(getLimiter).mockReturnValue({
      run: (task: () => Promise<unknown>) => new Promise((resolve, reject) => { release = () => task().then(resolve, reject); }),
    } as never);
    const pending = POST(multipart());
    await vi.waitFor(() => expect(release).toBeDefined());
    expect(withUploadedVideo).not.toHaveBeenCalled();
    await release!();
    expect((await pending).status).toBe(200);
    expect(withUploadedVideo).toHaveBeenCalledWith("https://ark.ap-southeast.bytepluses.com/api/v3/files", "test-key", expect.any(File), expect.any(Function), expect.any(AbortSignal));
    expect(vi.mocked(callSeedAudio).mock.calls[0][2].content).toEqual([{
      type: "video_url", video_url: { url: "https://files.test/v.mp4?sig=temporary" }, role: "dubbing_video",
    }]);
  });

  it("supports reference video uploads and preserves the reference role", async () => {
    const response = await POST(multipart({ mode: "video-to-audio", referenceVideo: { type: "upload" }, prompt: "Hello" }));
    expect(response.status).toBe(200);
    expect(vi.mocked(callSeedAudio).mock.calls[0][2].content).toContainEqual({
      type: "video_url", video_url: { url: "https://files.test/v.mp4?sig=temporary" }, role: "reference_video",
    });
  });

  it("accepts MOV without ftyp for both upload modes", async () => {
    for (const metadata of [local, { mode: "video-to-audio", referenceVideo: { type: "upload" }, prompt: "Hello" }]) {
      expect((await POST(multipart(metadata, movFile))).status).toBe(200);
    }
    expect(withUploadedVideo).toHaveBeenCalledTimes(2);
    expect(callSeedAudio).toHaveBeenCalledTimes(2);
  });

  it("preserves JSON URL requests without calling Files API", async () => {
    expect((await POST(json({ ...local, video: "https://x.test/v.mp4" }))).status).toBe(200);
    expect(withUploadedVideo).not.toHaveBeenCalled();
  });

  it("rejects missing files, conflicting sources, unsupported modes and renamed text", async () => {
    expect((await POST(json(local))).status).toBe(400);
    expect((await POST(multipart({ ...local, video: "https://x.test/v.mp4" }))).status).toBe(400);
    expect((await POST(multipart({ mode: "text-to-audio", prompt: "Hello" }))).status).toBe(400);
    expect((await POST(multipart(local, new File(["text"], "v.mp4")))).status).toBe(400);
    expect(withUploadedVideo).not.toHaveBeenCalled();
  });

  it("rejects empty and oversized files before any provider call", async () => {
    expect((await POST(multipart(local, new File([], "v.mp4")))).status).toBe(400);
    expect((await POST(multipart(local, new File([new Uint8Array(4_000_001)], "v.mp4")))).status).toBe(413);
    expect(withUploadedVideo).not.toHaveBeenCalled();
  });

  it("rejects duplicate and unexpected fields", async () => {
    const form = new FormData();
    form.append("request", JSON.stringify(local));
    form.append("video", file);
    form.append("video", file);
    expect((await POST(new Request("http://localhost", { method: "POST", body: form }))).status).toBe(400);
    expect(withUploadedVideo).not.toHaveBeenCalled();
  });

  it("returns normalized upload failures and honors missing configuration", async () => {
    vi.mocked(withUploadedVideo).mockRejectedValue(new UpstreamError("Video upload failed", 502));
    expect((await POST(multipart())).status).toBe(502);
    vi.mocked(getServerEnv).mockReturnValue({ endpoint: "https://ark.test", maxConcurrency: 2, audioHostSuffixes: [] });
    expect((await POST(multipart())).status).toBe(503);
  });

  it("does not upload a queued request that was cancelled before admission", async () => {
    let release: (() => Promise<unknown>) | undefined;
    vi.mocked(getLimiter).mockReturnValue({
      run: (task: () => Promise<unknown>) => new Promise((resolve, reject) => { release = () => task().then(resolve, reject); }),
    } as never);
    const controller = new AbortController();
    const original = multipart();
    const pending = POST(new Request(original, { signal: controller.signal }));
    await vi.waitFor(() => expect(release).toBeDefined());
    controller.abort();
    await release!();
    expect((await pending).status).toBe(499);
    expect(withUploadedVideo).not.toHaveBeenCalled();
    expect(callSeedAudio).not.toHaveBeenCalled();
  });
});
