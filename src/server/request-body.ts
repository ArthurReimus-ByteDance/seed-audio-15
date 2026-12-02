import "server-only";
import { UpstreamError } from "./upstream";

export async function readBoundedBody(request: Request, maxBytes: number): Promise<Response> {
  if (request.signal.aborted) throw new UpstreamError("Request cancelled", 499);
  const declared = Number(request.headers.get("content-length") ?? 0);
  if (declared > maxBytes) throw new UpstreamError("The request exceeds the upload limit. Use URLs or smaller files.", 413);
  const reader = request.body?.getReader();
  if (!reader) throw new UpstreamError("A request body is required", 400);
  const cancel = () => { void reader.cancel().catch(() => undefined); };
  request.signal.addEventListener("abort", cancel, { once: true });
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  try {
    while (true) {
      if (request.signal.aborted) throw new UpstreamError("Request cancelled", 499);
      const { done, value } = await reader.read();
      if (request.signal.aborted) throw new UpstreamError("Request cancelled", 499);
      if (done) break;
      bytes += value.byteLength;
      if (bytes > maxBytes) throw new UpstreamError("The request exceeds the upload limit. Use URLs or smaller files.", 413);
      chunks.push(value);
    }
  } catch (error) {
    await reader.cancel().catch(() => undefined);
    if (request.signal.aborted) throw new UpstreamError("Request cancelled", 499);
    throw error;
  } finally {
    request.signal.removeEventListener("abort", cancel);
    reader.releaseLock();
  }
  const body = new Uint8Array(bytes);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new Response(body, { headers: {
    "content-type": request.headers.get("content-type") ?? "application/json",
    "content-length": String(bytes),
  } });
}

export async function readMultipartBody(request: Request, maxBytes: number): Promise<FormData> {
  const bounded = await readBoundedBody(request, maxBytes);
  try {
    return await bounded.formData();
  } catch {
    throw new UpstreamError("Send valid multipart form data", 400);
  }
}
