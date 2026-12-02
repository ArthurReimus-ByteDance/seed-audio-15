import { describe, expect, it } from "vitest";
import { MAX_VIDEO_UPLOAD_BYTES } from "./seed-audio/constants";
import { describeVideoFileProblem, describeVideoDurationProblem, hasVideoContainer } from "./video-files";

describe("local video validation", () => {
  it("accepts MP4 and MOV, including absent browser MIME metadata", () => {
    for (const [name, type] of [["clip.mp4", "video/mp4"], ["CLIP.MOV", "video/quicktime"], ["clip.mp4", ""]]) {
      expect(describeVideoFileProblem({ name, type, size: MAX_VIDEO_UPLOAD_BYTES })).toBeNull();
    }
  });

  it("rejects empty, oversized, unsupported and conflicting files", () => {
    expect(describeVideoFileProblem({ name: "clip.mp4", type: "", size: 0 })).toMatch(/empty/);
    expect(describeVideoFileProblem({ name: "clip.mp4", type: "", size: MAX_VIDEO_UPLOAD_BYTES + 1 })).toMatch(/4 MB/);
    expect(describeVideoFileProblem({ name: "clip.srt", type: "application/x-subrip", size: 10 })).toMatch(/MP4 or MOV/);
    expect(describeVideoFileProblem({ name: "clip.mp4", type: "text/plain", size: 10 })).toMatch(/MP4 or MOV/);
  });

  it("checks container bytes rather than trusting the extension", async () => {
    expect(await hasVideoContainer(new Blob([new Uint8Array([0, 0, 0, 24]), "ftypisom"]))).toBe(true);
    expect(await hasVideoContainer(new Blob(["not a video"]))).toBe(false);
    expect(await hasVideoContainer(new Blob())).toBe(false);
  });

  it("accepts duration boundaries and rejects invalid durations", () => {
    expect(describeVideoDurationProblem(4)).toBeNull();
    expect(describeVideoDurationProblem(360)).toBeNull();
    for (const value of [0, 3.99, 360.01, NaN, Infinity]) {
      expect(describeVideoDurationProblem(value)).toMatch(/4-360 seconds/);
    }
  });
});
