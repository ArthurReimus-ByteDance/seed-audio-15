import "server-only";
import { UpstreamError } from "./upstream";

const UPLOAD_TIMEOUT_MS = 60_000;
const REQUEST_TIMEOUT_MS = 30_000;
const CLEANUP_TIMEOUT_MS = 10_000;
const READINESS_TIMEOUT_MS = 60_000;
const POLL_INTERVAL_MS = 1_000;
const MAX_POLL_ATTEMPTS = 60;
const MAX_RESPONSE_BYTES = 64 * 1024;
const FILE_ID_PATTERN = /^file-[A-Za-z0-9_-]{1,128}$/;

function cancelled(): UpstreamError {
  return new UpstreamError("Request cancelled", 499);
}

function assertNotCancelled(signal?: AbortSignal): void {
  if (signal?.aborted) throw cancelled();
}

function malformedResponse(): UpstreamError {
  return new UpstreamError("ModelArk Files returned an invalid response", 502);
}

async function readJson(response: Response, signal: AbortSignal): Promise<unknown> {
  if (!response.body) throw malformedResponse();
  const reader = response.body.getReader();
  let cancellationRequested = false;
  const cancelReader = () => {
    if (cancellationRequested) return;
    cancellationRequested = true;
    void reader.cancel().catch(() => {
      console.warn("ModelArk Files response cleanup failed");
    });
  };
  signal.addEventListener("abort", cancelReader, { once: true });
  const decoder = new TextDecoder();
  let received = 0;
  let text = "";
  try {
    signal.throwIfAborted();
    if (Number(response.headers.get("content-length")) > MAX_RESPONSE_BYTES) throw malformedResponse();
    while (true) {
      const { done, value } = await reader.read();
      signal.throwIfAborted();
      if (done) break;
      received += value.byteLength;
      if (received > MAX_RESPONSE_BYTES) throw malformedResponse();
      text += decoder.decode(value, { stream: true });
    }
    return JSON.parse(text + decoder.decode());
  } catch (error) {
    cancelReader();
    throw error;
  } finally {
    signal.removeEventListener("abort", cancelReader);
    reader.releaseLock();
  }
}

async function requestFile(
  endpoint: string,
  apiKey: string,
  method: "POST" | "GET" | "DELETE",
  timeoutMs: number,
  signal?: AbortSignal,
  body?: FormData,
): Promise<unknown> {
  assertNotCancelled(signal);
  const controller = new AbortController();
  const requestSignal = signal ? AbortSignal.any([signal, controller.signal]) : controller.signal;
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let rejectOnAbort: () => void = () => {};
  const aborted = new Promise<never>((_, reject) => {
    rejectOnAbort = () => reject(signal?.aborted ? cancelled() : new UpstreamError("ModelArk Files timed out", 504));
    requestSignal.addEventListener("abort", rejectOnAbort, { once: true });
  });
  try {
    return await Promise.race([
      (async () => {
        const response = await fetch(endpoint, {
          method,
          headers: { Authorization: `Bearer ${apiKey}` },
          body,
          signal: requestSignal,
          redirect: "error",
          cache: "no-store",
        });
        if (!response.ok) {
          const status = response.status >= 400 && response.status < 500 ? response.status : 502;
          throw new UpstreamError("ModelArk Files rejected the request", status);
        }
        return method === "DELETE" ? null : await readJson(response, requestSignal);
      })(),
      aborted,
    ]);
  } catch (error) {
    if (signal?.aborted) throw cancelled();
    if (requestSignal.aborted) throw new UpstreamError("ModelArk Files timed out", 504);
    if (error instanceof UpstreamError) throw error;
    throw new UpstreamError("Could not read the ModelArk Files response", 502);
  } finally {
    clearTimeout(timer);
    requestSignal.removeEventListener("abort", rejectOnAbort);
    controller.abort();
  }
}

function fileRecord(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw malformedResponse();
  return value as Record<string, unknown>;
}

function readFileId(record: Record<string, unknown>): string {
  const id = record.id;
  if (typeof id !== "string" || id !== id.trim() || !FILE_ID_PATTERN.test(id)) throw malformedResponse();
  return id;
}

function activeDownloadUrl(record: Record<string, unknown>, allowMissingStatus = false): string | null {
  if (record.status === "failed") throw new UpstreamError("ModelArk Files could not prepare the video", 502);
  if (record.status === undefined && allowMissingStatus) return null;
  if (record.status === "pending" || record.status === "processing") return null;
  if (record.status !== "active") throw malformedResponse();
  if (record.download_url === undefined || record.download_url === null) return null;
  if (typeof record.download_url !== "string") throw malformedResponse();
  let parsed: URL;
  try {
    parsed = new URL(record.download_url);
  } catch {
    throw malformedResponse();
  }
  if (parsed.protocol !== "https:" || parsed.username || parsed.password || record.download_url !== record.download_url.trim()) {
    throw malformedResponse();
  }
  return record.download_url;
}

function pause(milliseconds: number, signal?: AbortSignal): Promise<void> {
  assertNotCancelled(signal);
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
      reject(cancelled());
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, milliseconds);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

export async function withUploadedVideo<T>(
  endpoint: string,
  apiKey: string,
  file: File,
  run: (downloadUrl: string) => Promise<T>,
  signal?: AbortSignal,
): Promise<T> {
  assertNotCancelled(signal);
  const body = new FormData();
  body.append("file", file);
  body.append("purpose", "agent");
  body.append("expire_at", String(Math.floor(Date.now() / 1000) + 25 * 60 * 60));
  let ownedId: string | undefined;
  try {
    const uploaded = fileRecord(await requestFile(endpoint, apiKey, "POST", UPLOAD_TIMEOUT_MS, signal, body));
    ownedId = readFileId(uploaded);
    assertNotCancelled(signal);
    let downloadUrl = activeDownloadUrl(uploaded, true);
    const deadline = Date.now() + READINESS_TIMEOUT_MS;
    for (let attempt = 0; !downloadUrl && attempt < MAX_POLL_ATTEMPTS; attempt += 1) {
      assertNotCancelled(signal);
      if (attempt > 0) await pause(Math.min(POLL_INTERVAL_MS, Math.max(0, deadline - Date.now())), signal);
      const remaining = deadline - Date.now();
      if (remaining <= 0) throw new UpstreamError("ModelArk Files video readiness timed out", 504);
      const retrieved = fileRecord(await requestFile(
        `${endpoint}/${ownedId}`,
        apiKey,
        "GET",
        Math.min(REQUEST_TIMEOUT_MS, remaining),
        signal,
      ));
      if (readFileId(retrieved) !== ownedId) throw malformedResponse();
      downloadUrl = activeDownloadUrl(retrieved);
    }
    if (!downloadUrl) throw new UpstreamError("ModelArk Files video readiness timed out", 504);
    assertNotCancelled(signal);
    try {
      return await run(downloadUrl);
    } catch (error) {
      if (signal?.aborted) throw cancelled();
      throw error;
    }
  } finally {
    if (ownedId) {
      try {
        await requestFile(`${endpoint}/${ownedId}`, apiKey, "DELETE", CLEANUP_TIMEOUT_MS);
      } catch {
        console.warn("ModelArk Files cleanup failed");
      }
    }
  }
}
