import { describe, expect, it } from "vitest";
import { generateRequestSchema } from "./schemas";
import { buildUpstreamPayload } from "./payload";
import { hasUploadedVideo, resolveUploadedVideo } from "./video-source";

describe("video source resolution", () => {
  it.each([
    { mode: "video-translation", video: { type: "upload" }, targetLanguage: "en" },
    { mode: "video-to-audio", referenceVideo: { type: "upload" }, prompt: "Hi" },
  ])("resolves only a copy and never sends an unresolved source to Seed Audio", (input) => {
    const request = generateRequestSchema.parse(input);
    expect(hasUploadedVideo(request)).toBe(true);
    expect(() => buildUpstreamPayload("model", request)).toThrow(/Resolve the uploaded video/);
    const resolved = resolveUploadedVideo(request, "https://files.test/v.mp4?signature=temporary");
    expect(hasUploadedVideo(resolved)).toBe(false);
    expect(hasUploadedVideo(request)).toBe(true);
    expect(buildUpstreamPayload("model", resolved).content).toContainEqual(expect.objectContaining({
      type: "video_url", video_url: { url: "https://files.test/v.mp4?signature=temporary" },
    }));
  });

  it("rejects arbitrary file IDs, blob URLs and client-provided upload metadata", () => {
    for (const video of ["file-123", "blob:http://localhost/file", { type: "upload", fileId: "file-123" }, null]) {
      expect(generateRequestSchema.safeParse({ mode: "video-translation", video, targetLanguage: "en" }).success).toBe(false);
    }
  });

  it("does not resolve video into other generation modes", () => {
    const request = generateRequestSchema.parse({ mode: "text-to-audio", prompt: "Hi" });
    expect(hasUploadedVideo(request)).toBe(false);
    expect(() => resolveUploadedVideo(request, "https://files.test/v.mp4")).toThrow(/does not accept/);
  });
});
