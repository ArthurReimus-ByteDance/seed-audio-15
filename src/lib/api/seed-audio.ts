import { isCancel } from "axios";
import {
  generateResultSchema,
  statusSchema,
  type GenerateRequestInput,
  type GenerateResult,
  type GeneratedArtifact,
  type ServiceStatus,
} from "@/lib/seed-audio/schemas";
import { http, RequestCancelled } from "./http";
import { artifactLabel } from "@/lib/seed-audio/artifacts";
import { hasUploadedVideo } from "@/lib/seed-audio/video-source";
import { MAX_VIDEO_MULTIPART_BYTES, MULTIPART_OVERHEAD_BYTES } from "@/lib/seed-audio/constants";
import { requestBodyBytes } from "@/lib/seed-audio/size";
import { describeVideoFileProblem } from "@/lib/video-files";

export type GeneratedTrack = GenerateResult["audios"][number] & { blob: Blob };

export type DownloadedArtifact = GeneratedArtifact & { blob?: Blob };
export type GeneratedRun = Omit<GenerateResult, "audios" | "artifacts"> & { tracks: GeneratedTrack[]; artifacts?: DownloadedArtifact[] };

export async function fetchStatus(): Promise<ServiceStatus> {
  const { data } = await http.get("/status");
  return statusSchema.parse(data);
}

export async function fetchAudioBlob(url: string, signal?: AbortSignal): Promise<Blob> {
  const { data } = await http.get<Blob>(url, { baseURL: "", responseType: "blob", signal });
  return data;
}

export async function generateAudio(request: GenerateRequestInput, signal?: AbortSignal, videoFile?: File): Promise<GeneratedRun> {
  try {
    let body: GenerateRequestInput | FormData = request;
    if (hasUploadedVideo(request) !== Boolean(videoFile)) throw new Error("Choose either a video file or a URL.");
    if (videoFile) {
      const problem = describeVideoFileProblem(videoFile);
      if (problem) throw new Error(problem);
      if (videoFile.size + requestBodyBytes(request) + MULTIPART_OVERHEAD_BYTES > MAX_VIDEO_MULTIPART_BYTES) {
        throw new Error("The video and other inputs exceed the upload limit. Use URLs or smaller files.");
      }
      body = new FormData();
      body.append("request", JSON.stringify(request));
      body.append("video", videoFile, videoFile.name);
    }
    const { data } = await http.post("/generate", body, { signal });
    const result = generateResultSchema.parse(data);
    const tracks = await Promise.all(
      result.audios.map(async (audio) => ({ ...audio, blob: await fetchAudioBlob(audio.url, signal) })),
    );
    const warnings = [...(result.warnings ?? [])];
    const artifacts = await Promise.all((result.artifacts ?? []).map(async (artifact): Promise<DownloadedArtifact> => {
      try {
        return { ...artifact, blob: await fetchAudioBlob(artifact.url, signal) };
      } catch (error) {
        if (isCancel(error) || signal?.aborted) throw new RequestCancelled();
        warnings.push(`${artifactLabel(artifact)} could not be downloaded or saved. Retry the download before the link expires.`);
        return artifact;
      }
    }));
    return { id: result.id, model: result.model, created: result.created, outputFormat: result.outputFormat, usage: result.usage, raw: result.raw, tracks, artifacts, warnings };
  } catch (error) {
    if (isCancel(error)) throw new RequestCancelled();
    throw error;
  }
}
