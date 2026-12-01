import { beforeEach, describe, expect, it, vi } from "vitest";
import type { GeneratedRun } from "./api/seed-audio";
import { buildHistoryEntry } from "./history-persist";
import { deleteBlobs, saveBlob } from "./storage/audio-blobs";

vi.mock("./storage/audio-blobs", () => ({
  blobKey: (id: string, index: number) => `${id}:${index}`,
  saveBlob: vi.fn(),
  deleteBlobs: vi.fn(),
}));

const request = { mode: "text-to-audio" as const, prompt: "Hello", config: {} };
const run = (): GeneratedRun => ({
  id: "upstream", model: "model", created: 1, outputFormat: "wav", usage: null, raw: {},
  tracks: [{ url: "/audio", blob: new Blob(["audio"]) }],
  artifacts: [
    { kind: "subtitles", format: "srt", url: "/srt", blob: new Blob(["subtitle"]) },
    { kind: "subtitles_source", format: "srt", url: "/source-srt" },
  ],
});

beforeEach(() => {
  vi.mocked(saveBlob).mockReset().mockResolvedValue();
  vi.mocked(deleteBlobs).mockReset().mockResolvedValue();
});

describe("history output persistence", () => {
  it("saves downloaded subtitles under distinct keys without persisting expiring URLs", async () => {
    const entry = await buildHistoryEntry(request, "Text to Audio", run());
    expect(entry.tracks).toHaveLength(1);
    expect(entry.artifacts).toEqual([{ key: `${entry.id}:1`, kind: "subtitles", format: "srt", size: 8 }]);
    expect(saveBlob).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(entry)).not.toContain("/source-srt");
  });

  it("supports audio-only historical results", async () => {
    const entry = await buildHistoryEntry(request, "Audio", { ...run(), artifacts: undefined });
    expect(entry.artifacts).toEqual([]);
    expect(saveBlob).toHaveBeenCalledTimes(1);
  });

  it("cleans up partial writes when browser storage is full", async () => {
    vi.mocked(saveBlob).mockResolvedValueOnce().mockRejectedValueOnce(new Error("Quota exceeded"));
    await expect(buildHistoryEntry(request, "Audio", run())).rejects.toThrow("Quota exceeded");
    expect(deleteBlobs).toHaveBeenCalledWith([expect.stringMatching(/:0$/), expect.stringMatching(/:1$/)]);
  });
});
