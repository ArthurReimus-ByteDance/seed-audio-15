import { beforeEach, describe, expect, it, vi } from "vitest";
import type { GeneratedRun } from "@/lib/api/seed-audio";
import { RequestCancelled } from "@/lib/api/http";
import type { GenerateRequest } from "@/lib/seed-audio/schemas";

const generateAudio = vi.fn();
const buildHistoryEntry = vi.fn();
const muxDubbedVideo = vi.fn();
const toast = { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() };

vi.mock("@/lib/api/seed-audio", () => ({ generateAudio: (...args: unknown[]) => generateAudio(...args) }));
vi.mock("@/lib/api/mux", async (importOriginal) => ({ ...(await importOriginal<object>()), muxDubbedVideo: (...args: unknown[]) => muxDubbedVideo(...args) }));
vi.mock("@/lib/history-persist", () => ({ buildHistoryEntry: (...args: unknown[]) => buildHistoryEntry(...args) }));
vi.mock("sonner", () => ({ toast }));

const { useJobsStore, registerJobNavigator } = await import("./jobs");
const { useHistoryStore } = await import("./history");

const request: GenerateRequest = { mode: "text-to-audio", prompt: "Hello", config: {} };

const run = (): GeneratedRun => ({
  id: "r1",
  model: "ep",
  created: 1,
  outputFormat: "wav",
  usage: null,
  raw: {},
  tracks: [{ url: "/api/audio?src=x", blob: new Blob(["audio"]) }],
});

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
const jobs = () => useJobsStore.getState().jobs;

beforeEach(() => {
  useJobsStore.setState({ jobs: [] });
  useHistoryStore.setState({ entries: [] });
  generateAudio.mockReset();
  muxDubbedVideo.mockReset();
  buildHistoryEntry.mockReset();
  Object.values(toast).forEach((fn) => fn.mockReset());
  buildHistoryEntry.mockImplementation(async (_request, title: string) => ({ id: crypto.randomUUID(), createdAt: 1, mode: "text-to-audio", title, prompt: "Hello", config: {}, tracks: [], usage: null }));
  registerJobNavigator(null);
});

describe("jobs store", () => {
  it("runs every take as its own job, in order, and saves each to history", async () => {
    generateAudio.mockImplementation(async () => run());
    const ids = useJobsStore.getState().submit({ request, title: "Text to Audio", takes: 2 });
    expect(ids).toHaveLength(2);
    expect(jobs().map((job) => [job.take, job.takes, job.status])).toEqual([[1, 2, "running"], [2, 2, "running"]]);
    await settle();
    expect(jobs().every((job) => job.status === "succeeded")).toBe(true);
    expect(jobs()[0].result?.urls).toHaveLength(1);
    expect(useHistoryStore.getState().entries).toHaveLength(2);
    expect(toast.success).toHaveBeenCalledTimes(2);
    expect(jobs()[0].result?.run.id).toBe("r1");
  });

  it("marks a failing job as failed with a readable message and toasts it", async () => {
    generateAudio.mockRejectedValue(new Error("boom"));
    useJobsStore.getState().submit({ request, title: "t", takes: 1 });
    await settle();
    expect(jobs()[0]).toMatchObject({ status: "failed", error: "boom" });
    expect(toast.error).toHaveBeenCalledWith("boom");
  });

  it("keeps a successful result even if saving to history fails", async () => {
    generateAudio.mockImplementation(async () => run());
    buildHistoryEntry.mockRejectedValue(new Error("quota"));
    useJobsStore.getState().submit({ request, title: "t", takes: 1 });
    await settle();
    expect(jobs()[0].status).toBe("succeeded");
    expect(jobs()[0].result?.savedToHistory).toBe(false);
    expect(toast.warning).toHaveBeenCalled();
    expect(useHistoryStore.getState().entries).toHaveLength(0);
  });

  it("cancels a running job without reporting an error", async () => {
    generateAudio.mockImplementation(
      (_request: unknown, signal: AbortSignal) => new Promise((_resolve, reject) => signal.addEventListener("abort", () => reject(new RequestCancelled()))),
    );
    const [id] = useJobsStore.getState().submit({ request, title: "t", takes: 1 });
    useJobsStore.getState().cancel(id);
    await settle();
    expect(jobs()[0].status).toBe("cancelled");
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("retries a failed job as a fresh job and removes the old one", async () => {
    generateAudio.mockRejectedValueOnce(new Error("boom")).mockImplementation(async () => run());
    const [id] = useJobsStore.getState().submit({ request, title: "t", takes: 1 });
    await settle();
    useJobsStore.getState().retry(id);
    expect(jobs()).toHaveLength(1);
    expect(jobs()[0].id).not.toBe(id);
    await settle();
    expect(jobs()[0].status).toBe("succeeded");
  });

  it("refuses to retry or dismiss a job that is still running", () => {
    generateAudio.mockImplementation(() => new Promise(() => undefined));
    const [id] = useJobsStore.getState().submit({ request, title: "t", takes: 1 });
    useJobsStore.getState().retry(id);
    useJobsStore.getState().dismiss(id);
    expect(jobs()).toHaveLength(1);
    expect(jobs()[0].id).toBe(id);
  });

  it("revokes object URLs when a finished job is dismissed", async () => {
    generateAudio.mockImplementation(async () => run());
    const revoke = vi.spyOn(URL, "revokeObjectURL");
    const [id] = useJobsStore.getState().submit({ request, title: "t", takes: 1 });
    await settle();
    useJobsStore.getState().dismiss(id);
    expect(revoke).toHaveBeenCalledTimes(1);
    expect(jobs()).toHaveLength(0);
    revoke.mockRestore();
  });

  it("clears only finished jobs for the requested mode", async () => {
    generateAudio.mockImplementation(async () => run());
    useJobsStore.getState().submit({ request, title: "t", takes: 1 });
    await settle();
    generateAudio.mockImplementation(() => new Promise(() => undefined));
    useJobsStore.getState().submit({ request, title: "t", takes: 1 });
    useJobsStore.getState().dismissFinished("text-to-audio");
    expect(jobs().map((job) => job.status)).toEqual(["running"]);
  });

  it("offers a View action that navigates to the mode's studio", async () => {
    generateAudio.mockImplementation(async () => run());
    const navigate = vi.fn();
    registerJobNavigator(navigate);
    useJobsStore.getState().submit({ request, title: "t", takes: 1 });
    await settle();
    const options = toast.success.mock.calls[0][1] as { action: { onClick: () => void } };
    options.action.onClick();
    expect(navigate).toHaveBeenCalledWith("/studio/text-to-audio");
  });
});

describe("dubbed video", () => {
  const dubRequest: GenerateRequest = { mode: "video-translation", video: "https://media.example.com/source.mp4", targetLanguage: "ja", glossaries: [], config: {} };
  const submitDub = async (muxVideo: boolean) => {
    const [id] = useJobsStore.getState().submit({ request: dubRequest, title: "Video Dubbing", takes: 1, muxVideo });
    await settle();
    return id;
  };
  const mux = () => jobs()[0].result?.mux;

  beforeEach(() => generateAudio.mockImplementation(async () => run()));

  it("uses a downloaded API video instead of running ffmpeg again", async () => {
    generateAudio.mockResolvedValue({ ...run(), artifacts: [{ kind: "video", format: "mp4", url: "/video", blob: new Blob(["mp4"]) }] });
    await submitDub(true);
    expect(muxDubbedVideo).not.toHaveBeenCalled();
  });

  it("can fall back to ffmpeg when the API video download failed", async () => {
    generateAudio.mockResolvedValue({ ...run(), artifacts: [{ kind: "video", format: "mp4", url: "/expired-video" }] });
    muxDubbedVideo.mockResolvedValue(new Blob(["mp4"]));
    await submitDub(true);
    await settle();
    expect(muxDubbedVideo).toHaveBeenCalledTimes(1);
    expect(mux()?.status).toBe("done");
  });

  it("combines the dub with the original video automatically when asked", async () => {
    muxDubbedVideo.mockResolvedValue(new Blob(["mp4-bytes"], { type: "video/mp4" }));
    await submitDub(true);
    await settle();
    expect(muxDubbedVideo).toHaveBeenCalledWith(dubRequest.video, { url: "x", blob: expect.any(Blob) }, expect.any(AbortSignal));
    expect(mux()).toMatchObject({ status: "done", size: 9 });
    expect(mux()?.url).toMatch(/^blob:/);
    expect(toast.success).toHaveBeenCalledWith("Dubbed video is ready");
  });

  it("does nothing automatically when not asked, and can be started by hand", async () => {
    muxDubbedVideo.mockResolvedValue(new Blob(["x"]));
    const id = await submitDub(false);
    expect(muxDubbedVideo).not.toHaveBeenCalled();
    expect(mux()).toBeNull();
    await useJobsStore.getState().createDubbedVideo(id);
    expect(mux()?.status).toBe("done");
  });

  it("reports a failure, allows trying again, and toasts the reason", async () => {
    muxDubbedVideo.mockRejectedValueOnce(new Error("ffmpeg not installed")).mockResolvedValueOnce(new Blob(["ok"]));
    const id = await submitDub(true);
    await settle();
    expect(mux()).toMatchObject({ status: "failed", error: "ffmpeg not installed" });
    expect(toast.error).toHaveBeenCalledWith("ffmpeg not installed");
    await useJobsStore.getState().createDubbedVideo(id);
    expect(mux()?.status).toBe("done");
  });

  it("ignores a second request while one is running and supports cancel", async () => {
    muxDubbedVideo.mockImplementation((_url: string, _blob: Blob, signal: AbortSignal) => new Promise((_resolve, reject) => signal.addEventListener("abort", () => reject(new RequestCancelled()))));
    const id = await submitDub(true);
    await settle();
    expect(mux()?.status).toBe("running");
    void useJobsStore.getState().createDubbedVideo(id);
    expect(muxDubbedVideo).toHaveBeenCalledTimes(1);
    useJobsStore.getState().cancelDubbedVideo(id);
    await settle();
    expect(mux()).toBeNull();
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("never muxes jobs that are not dubbing", async () => {
    const [id] = useJobsStore.getState().submit({ request, title: "t", takes: 1, muxVideo: true });
    await settle();
    await useJobsStore.getState().createDubbedVideo(id);
    expect(muxDubbedVideo).not.toHaveBeenCalled();
  });

  it("revokes both the audio and the video URLs when the result is dismissed", async () => {
    muxDubbedVideo.mockResolvedValue(new Blob(["x"]));
    const id = await submitDub(true);
    await settle();
    const revoke = vi.spyOn(URL, "revokeObjectURL");
    useJobsStore.getState().dismiss(id);
    expect(revoke).toHaveBeenCalledTimes(2);
    revoke.mockRestore();
  });
});

describe("completion toasts", () => {
  it("are skipped when the user is already looking at that studio page, but errors never are", async () => {
    vi.stubGlobal("window", { location: { pathname: "/studio/text-to-audio" } });
    generateAudio.mockImplementationOnce(async () => run()).mockRejectedValueOnce(new Error("boom"));
    useJobsStore.getState().submit({ request, title: "t", takes: 1 });
    await settle();
    expect(toast.success).not.toHaveBeenCalled();
    useJobsStore.getState().submit({ request, title: "t", takes: 1 });
    await settle();
    expect(toast.error).toHaveBeenCalledWith("boom");
    vi.unstubAllGlobals();
  });

  it("still appear when the user is on another page", async () => {
    vi.stubGlobal("window", { location: { pathname: "/library" } });
    generateAudio.mockImplementation(async () => run());
    useJobsStore.getState().submit({ request, title: "t", takes: 1 });
    await settle();
    expect(toast.success).toHaveBeenCalledTimes(1);
    vi.unstubAllGlobals();
  });
});

describe("runtime video ownership", () => {
  const videoFile = new File(["video"], "source.mp4", { type: "video/mp4" });
  const localRequest: GenerateRequest = { mode: "video-translation", video: { type: "upload" }, targetLanguage: "en", glossaries: [], config: {} };

  it("retains the immutable original for every independent take and retry", async () => {
    generateAudio.mockRejectedValue(new Error("failed"));
    const ids = useJobsStore.getState().submit({ request: localRequest, title: "Dub", takes: 2, videoFile });
    await settle();
    expect(generateAudio).toHaveBeenCalledTimes(2);
    expect(generateAudio.mock.calls.every((call) => call[2] === videoFile)).toBe(true);
    expect(jobs().every((job) => job.videoFile === videoFile)).toBe(true);
    useJobsStore.getState().retry(ids[0]);
    await settle();
    expect(generateAudio.mock.calls[2][2]).toBe(videoFile);
    expect(localRequest.video).toEqual({ type: "upload" });
  });

  it("uses the local original for delayed mux without a temporary provider URL", async () => {
    generateAudio.mockResolvedValue(run());
    muxDubbedVideo.mockResolvedValue(new Blob(["mp4"]));
    const [id] = useJobsStore.getState().submit({ request: localRequest, title: "Dub", takes: 1, videoFile });
    await settle();
    await useJobsStore.getState().createDubbedVideo(id);
    expect(muxDubbedVideo).toHaveBeenCalledWith(videoFile, expect.any(Object), expect.any(AbortSignal));
    expect(jobs()[0].result?.mux?.status).toBe("done");
    useJobsStore.getState().dismiss(id);
    expect(jobs()).toHaveLength(0);
  });
});
