import { beforeEach, describe, expect, it, vi } from "vitest";
import { deleteBlobs } from "@/lib/storage/audio-blobs";
import { HISTORY_LIMIT, useHistoryStore, type HistoryEntry } from "./history";

vi.mock("zustand/middleware", () => ({ persist: (initializer: unknown) => initializer }));
vi.mock("@/lib/storage/audio-blobs", () => ({ deleteBlobs: vi.fn().mockResolvedValue(undefined) }));

const entry = (id: string): HistoryEntry => ({
  id, createdAt: 1, mode: "video-translation", title: "Dubbing", prompt: "Dub to fr", config: {}, usage: null,
  tracks: [{ key: `${id}:audio`, format: "wav", size: 100 }],
  artifacts: [{ key: `${id}:srt`, format: "srt", kind: "subtitles", size: 20 }],
});

beforeEach(() => {
  useHistoryStore.setState({ entries: [] });
  vi.mocked(deleteBlobs).mockClear();
});

describe("history file cleanup", () => {
  it("removes audio and subtitle blobs together", () => {
    useHistoryStore.setState({ entries: [entry("one"), entry("two")] });
    useHistoryStore.getState().removeEntry("one");
    expect(deleteBlobs).toHaveBeenCalledWith(["one:audio", "one:srt"]);
    expect(useHistoryStore.getState().entries.map((item) => item.id)).toEqual(["two"]);
  });

  it("clears mixed old and new history entries", () => {
    useHistoryStore.setState({ entries: [entry("one"), { ...entry("old"), artifacts: undefined }] });
    useHistoryStore.getState().clear();
    expect(deleteBlobs).toHaveBeenCalledWith(["one:audio", "one:srt", "old:audio"]);
    expect(useHistoryStore.getState().entries).toEqual([]);
  });

  it("evicts subtitle blobs when the history limit is reached", () => {
    useHistoryStore.setState({ entries: Array.from({ length: HISTORY_LIMIT }, (_, index) => entry(String(index))) });
    useHistoryStore.getState().addEntry(entry("new"));
    expect(useHistoryStore.getState().entries).toHaveLength(HISTORY_LIMIT);
    expect(deleteBlobs).toHaveBeenCalledWith([`${HISTORY_LIMIT - 1}:audio`, `${HISTORY_LIMIT - 1}:srt`]);
  });
});
