import type { GeneratedRun } from "@/lib/api/seed-audio";
import { blobKey, deleteBlobs, saveBlob } from "@/lib/storage/audio-blobs";
import type { GenerateRequest } from "@/lib/seed-audio/schemas";
import type { HistoryEntry } from "@/stores/history";

export function describeRequest(request: GenerateRequest): string {
  return request.mode === "video-translation" ? `Dub to ${request.targetLanguage}` : request.prompt;
}

export async function buildHistoryEntry(request: GenerateRequest, title: string, run: GeneratedRun, take?: string): Promise<HistoryEntry> {
  const id = crypto.randomUUID();
  const downloaded = (run.artifacts ?? []).flatMap((artifact) => artifact.blob ? [{ ...artifact, blob: artifact.blob }] : []);
  const files = [...run.tracks, ...downloaded].map((file, index) => ({ key: blobKey(id, index), blob: file.blob }));
  const writes = await Promise.allSettled(files.map((file) => saveBlob(file.key, file.blob)));
  const failed = writes.find((write) => write.status === "rejected");
  if (failed?.status === "rejected") {
    await deleteBlobs(files.map((file) => file.key));
    throw failed.reason;
  }
  const tracks = run.tracks.map((track, index) => ({
    key: files[index].key, type: track.type, description: track.description, format: run.outputFormat, size: track.blob.size,
  }));
  const artifacts = downloaded.map((artifact, index) => ({
    key: files[run.tracks.length + index].key, kind: artifact.kind, format: artifact.format, size: artifact.blob.size,
  }));
  return {
    id,
    createdAt: Date.now(),
    mode: request.mode,
    title,
    prompt: describeRequest(request),
    config: request.config,
    tracks,
    artifacts,
    usage: run.usage,
    meta: { id: run.id, model: run.model, created: run.created, take },
  };
}
