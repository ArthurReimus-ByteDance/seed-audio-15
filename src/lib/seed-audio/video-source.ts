import type { GenerateRequest, GenerateRequestInput } from "./schemas";

export function hasUploadedVideo(request: GenerateRequestInput): boolean {
  if (request.mode === "video-to-audio") return typeof request.referenceVideo !== "string";
  if (request.mode === "video-translation") return typeof request.video !== "string";
  return false;
}

export function resolveUploadedVideo(request: GenerateRequest, url: string): GenerateRequest {
  if (request.mode === "video-to-audio") return { ...request, referenceVideo: url };
  if (request.mode === "video-translation") return { ...request, video: url };
  throw new Error("This mode does not accept video uploads");
}
