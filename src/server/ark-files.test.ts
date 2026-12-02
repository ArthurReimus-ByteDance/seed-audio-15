import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { withUploadedVideo } from "./ark-files";
import { UpstreamError } from "./upstream";

const endpoint = "https://ark.example.com/api/v3/files";
const apiKey = "private-test-key";
const fileId = "file-20261202Abc123";
const ownedEndpoint = `${endpoint}/${fileId}`;
const downloadUrl = "https://media.example.com/video%2Fclip.mp4?X-Tos-Expires=86400&X-Tos-Signature=a%2Bb%2Fc&part=1&part=2";
const file = new File(["video"], "clip.mp4", { type: "video/mp4" });
const fetchMock = vi.fn<typeof fetch>();

function fileResponse(fields: Record<string, unknown> = {}): Response {
  return Response.json({ id: fileId, status: "active", download_url: downloadUrl, ...fields });
}

function cleanupResponse(): Response {
  return new Response(null, { status: 204 });
}

function abortingFetch(_input: string | URL | Request, init?: RequestInit): Promise<Response> {
  return new Promise((_, reject) => {
    init?.signal?.addEventListener("abort", () => reject(new Error(`secret ${apiKey} ${downloadUrl}`)), { once: true });
  });
}

async function expectStatus(result: Promise<unknown>, status: number): Promise<UpstreamError> {
  const error: unknown = await result.catch((failure: unknown) => failure);
  expect(error).toBeInstanceOf(UpstreamError);
  expect(error).toMatchObject({ status });
  const upstreamError = error as UpstreamError;
  expect(upstreamError.message).not.toContain(apiKey);
  expect(upstreamError.message).not.toContain(downloadUrl);
  expect(upstreamError.message).not.toContain(fileId);
  return upstreamError;
}

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("withUploadedVideo", () => {
  it("uploads multipart once, preserves the expiring URL, returns the callback result, and deletes the owned ID", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-02T10:00:00Z"));
    fetchMock.mockResolvedValueOnce(fileResponse()).mockResolvedValueOnce(cleanupResponse());
    const result = { output: "generated" };
    const run = vi.fn(async () => result);

    await expect(withUploadedVideo(endpoint, apiKey, file, run)).resolves.toBe(result);

    expect(run).toHaveBeenCalledExactlyOnceWith(downloadUrl);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const [uploadEndpoint, upload] = fetchMock.mock.calls[0];
    expect(uploadEndpoint).toBe(endpoint);
    expect(upload).toMatchObject({
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}` },
      redirect: "error",
      cache: "no-store",
      signal: expect.any(AbortSignal),
    });
    expect(new Headers(upload?.headers).has("Content-Type")).toBe(false);
    expect(upload?.body).toBeInstanceOf(FormData);
    const body = upload?.body as FormData;
    expect([...body.keys()]).toEqual(["file", "purpose", "expire_at"]);
    expect(body.get("file")).toBe(file);
    expect(body.get("purpose")).toBe("agent");
    expect(body.get("expire_at")).toBe(String(Math.floor(Date.now() / 1000) + 25 * 60 * 60));
    expect(fetchMock.mock.calls[1]).toEqual([ownedEndpoint, expect.objectContaining({ method: "DELETE", redirect: "error" })]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each(["pending", "processing"])("polls %s then active without uploading again", async (status) => {
    vi.useFakeTimers();
    fetchMock
      .mockResolvedValueOnce(fileResponse({ status, download_url: undefined }))
      .mockResolvedValueOnce(fileResponse({ status, download_url: undefined }))
      .mockResolvedValueOnce(fileResponse())
      .mockResolvedValueOnce(cleanupResponse());
    const run = vi.fn(async () => "done");
    const result = withUploadedVideo(endpoint, apiKey, file, run);
    const assertion = expect(result).resolves.toBe("done");
    await vi.runAllTimersAsync();
    await assertion;

    expect(fetchMock.mock.calls.map(([url, init]) => [url, init?.method])).toEqual([
      [endpoint, "POST"],
      [ownedEndpoint, "GET"],
      [ownedEndpoint, "GET"],
      [ownedEndpoint, "DELETE"],
    ]);
    expect(run).toHaveBeenCalledExactlyOnceWith(downloadUrl);
  });

  it.each([
    { id: fileId },
    { id: fileId, status: "active" },
    { id: fileId, status: "active", download_url: null },
  ])("retrieves a known ID when the upload lacks a download URL: %j", async (upload) => {
    fetchMock
      .mockResolvedValueOnce(Response.json(upload))
      .mockResolvedValueOnce(fileResponse())
      .mockResolvedValueOnce(cleanupResponse());

    await expect(withUploadedVideo(endpoint, apiKey, file, async () => "done")).resolves.toBe("done");
    expect(fetchMock.mock.calls.map(([, init]) => init?.method)).toEqual(["POST", "GET", "DELETE"]);
    expect(fetchMock.mock.calls[1][0]).toBe(ownedEndpoint);
  });

  it.each(["upload", "poll"])("stops on failed %s status and cleans up without exposing provider details", async (stage) => {
    if (stage === "poll") {
      fetchMock.mockResolvedValueOnce(fileResponse({ status: "processing", download_url: undefined }));
    }
    fetchMock
      .mockResolvedValueOnce(fileResponse({ status: "failed", error: `${apiKey} ${downloadUrl}`, status_details: apiKey }))
      .mockResolvedValueOnce(cleanupResponse());
    const run = vi.fn(async () => "unexpected");

    await expectStatus(withUploadedVideo(endpoint, apiKey, file, run), 502);
    expect(run).not.toHaveBeenCalled();
    expect(fetchMock.mock.calls.at(-1)?.[0]).toBe(ownedEndpoint);
    expect(fetchMock.mock.calls.at(-1)?.[1]?.method).toBe("DELETE");
    expect(fetchMock.mock.calls.filter(([, init]) => init?.method === "GET")).toHaveLength(stage === "poll" ? 1 : 0);
  });

  it.each([
    null,
    [],
    {},
    { id: "" },
    { id: 123 },
    { id: "file-" },
    { id: "other-123" },
    { id: "file-123/../../another" },
    { id: "file-123?delete=all" },
    { id: "file-123\n" },
    { id: "https://evil.example.com/file-123" },
  ])("rejects malformed upload identity without guessing an ID to delete: %j", async (upload) => {
    fetchMock.mockResolvedValueOnce(Response.json(upload));
    const run = vi.fn(async () => "unexpected");

    await expectStatus(withUploadedVideo(endpoint, apiKey, file, run), 502);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(run).not.toHaveBeenCalled();
  });

  it.each([
    { status: "unknown" },
    { status: 123 },
    { download_url: 123 },
    { download_url: "" },
    { download_url: "invalid" },
    { download_url: "http://media.example.com/clip.mp4" },
    { download_url: "https://user:pass@media.example.com/clip.mp4" },
    { download_url: "https://user@media.example.com/clip.mp4" },
    { download_url: "file:///tmp/clip.mp4" },
    { download_url: "javascript:alert(1)" },
  ])("records the owned ID before rejecting malformed readiness: %j", async (fields) => {
    fetchMock.mockResolvedValueOnce(fileResponse(fields)).mockResolvedValueOnce(cleanupResponse());
    const run = vi.fn(async () => "unexpected");

    await expectStatus(withUploadedVideo(endpoint, apiKey, file, run), 502);
    expect(run).not.toHaveBeenCalled();
    expect(fetchMock.mock.calls[1]).toEqual([ownedEndpoint, expect.objectContaining({ method: "DELETE" })]);
  });

  it("never switches ownership to a different ID returned by polling", async () => {
    fetchMock
      .mockResolvedValueOnce(Response.json({ id: fileId }))
      .mockResolvedValueOnce(fileResponse({ id: "file-different123" }))
      .mockResolvedValueOnce(cleanupResponse());

    await expectStatus(withUploadedVideo(endpoint, apiKey, file, async () => "unexpected"), 502);
    expect(fetchMock.mock.calls.at(-1)?.[0]).toBe(ownedEndpoint);
  });

  it.each([
    null,
    { status: "active", download_url: downloadUrl },
    { id: "file-123/other", status: "active", download_url: downloadUrl },
    { id: fileId },
    { id: fileId, status: "active", download_url: "https://user:pass@media.example.com/video.mp4" },
  ])("rejects malformed retrieval responses and deletes only the upload ID: %j", async (retrieved) => {
    fetchMock
      .mockResolvedValueOnce(Response.json({ id: fileId }))
      .mockResolvedValueOnce(Response.json(retrieved))
      .mockResolvedValueOnce(cleanupResponse());
    const run = vi.fn(async () => "unexpected");

    await expectStatus(withUploadedVideo(endpoint, apiKey, file, run), 502);
    expect(run).not.toHaveBeenCalled();
    expect(fetchMock.mock.calls.map(([url, init]) => [url, init?.method])).toEqual([
      [endpoint, "POST"],
      [ownedEndpoint, "GET"],
      [ownedEndpoint, "DELETE"],
    ]);
  });

  it.each(["http", "transport", "json"])("sanitizes a %s retrieval failure and still cleans up", async (failure) => {
    fetchMock.mockResolvedValueOnce(Response.json({ id: fileId }));
    if (failure === "http") {
      fetchMock.mockResolvedValueOnce(new Response(`raw ${apiKey} ${downloadUrl}`, { status: 503 }));
    } else if (failure === "transport") {
      fetchMock.mockRejectedValueOnce(new Error(`${apiKey} ${downloadUrl}`));
    } else {
      fetchMock.mockResolvedValueOnce(new Response(`invalid json ${apiKey} ${downloadUrl}`));
    }
    fetchMock.mockResolvedValueOnce(cleanupResponse());

    await expectStatus(withUploadedVideo(endpoint, apiKey, file, async () => "unexpected"), 502);
    expect(fetchMock.mock.calls.map(([, init]) => init?.method)).toEqual(["POST", "GET", "DELETE"]);
  });

  it.each([400, 401, 403, 413, 429, 500, 503])("sanitizes an HTTP %s upload failure and never retries", async (status) => {
    fetchMock.mockResolvedValueOnce(new Response(`raw ${apiKey} ${downloadUrl}`, { status }));
    const run = vi.fn(async () => "unexpected");

    const error = await expectStatus(withUploadedVideo(endpoint, apiKey, file, run), status >= 500 ? 502 : status);
    expect(error.message).not.toContain("raw");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(run).not.toHaveBeenCalled();
  });

  it("sanitizes upload transport failures without retrying or deleting an unknown file", async () => {
    fetchMock.mockRejectedValueOnce(new TypeError(`fetch failed ${apiKey} ${downloadUrl}`));

    await expectStatus(withUploadedVideo(endpoint, apiKey, file, async () => "unexpected"), 502);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("rejects redirects without following them or retrying", async () => {
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 307, headers: { Location: downloadUrl } }));

    await expectStatus(withUploadedVideo(endpoint, apiKey, file, async () => "unexpected"), 502);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][1]?.redirect).toBe("error");
  });

  it("rejects invalid JSON without exposing the raw body", async () => {
    fetchMock.mockResolvedValueOnce(new Response(`not json ${apiKey} ${downloadUrl}`));

    await expectStatus(withUploadedVideo(endpoint, apiKey, file, async () => "unexpected"), 502);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it.each([true, false])("bounds JSON response bytes with content length present: %s", async (withLength) => {
    const body = JSON.stringify({ id: fileId, status: "active", download_url: downloadUrl, padding: "x".repeat(1024 * 1024) });
    fetchMock.mockResolvedValueOnce(new Response(body, {
      headers: withLength ? { "Content-Length": String(body.length) } : undefined,
    }));

    await expectStatus(withUploadedVideo(endpoint, apiKey, file, async () => "unexpected"), 502);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it.each([true, false])("cancels an oversized open response stream with content length present: %s", async (withLength) => {
    const cancel = vi.fn();
    const response = new Response(new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array(128 * 1024));
      },
      cancel,
    }), { headers: withLength ? { "Content-Length": String(128 * 1024) } : undefined });
    fetchMock.mockResolvedValueOnce(response);

    await expectStatus(withUploadedVideo(endpoint, apiKey, file, async () => "unexpected"), 502);
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(response.body?.locked).toBe(false);
  });

  it("attempts reader cancellation after a body read error without leaking cancellation failures", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const response = new Response(new ReadableStream<Uint8Array>({
      start(controller) {
        controller.error(new Error(`${apiKey} ${downloadUrl}`));
      },
    }));
    const getReader = response.body!.getReader.bind(response.body);
    let cancel: ReturnType<typeof vi.spyOn> | undefined;
    vi.spyOn(response.body!, "getReader").mockImplementation(() => {
      const reader = getReader();
      cancel = vi.spyOn(reader, "cancel");
      return reader;
    });
    fetchMock.mockResolvedValueOnce(response);

    await expectStatus(withUploadedVideo(endpoint, apiKey, file, async () => "unexpected"), 502);
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(response.body?.locked).toBe(false);
    const log = JSON.stringify(warn.mock.calls);
    expect(log).not.toContain(apiKey);
    expect(log).not.toContain(downloadUrl);
  });

  it("does not upload when already cancelled", async () => {
    const controller = new AbortController();
    controller.abort(new Error(apiKey));

    await expectStatus(withUploadedVideo(endpoint, apiKey, file, async () => "unexpected", controller.signal), 499);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("propagates cancellation during upload without retrying", async () => {
    const controller = new AbortController();
    fetchMock.mockImplementationOnce(abortingFetch);
    const result = withUploadedVideo(endpoint, apiKey, file, async () => "unexpected", controller.signal);
    controller.abort(new Error(apiKey));

    await expectStatus(result, 499);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("cleans up independently when cancellation interrupts a GET", async () => {
    const controller = new AbortController();
    fetchMock
      .mockResolvedValueOnce(Response.json({ id: fileId }))
      .mockImplementationOnce((input, init) => {
        const pending = abortingFetch(input, init);
        controller.abort();
        return pending;
      })
      .mockImplementationOnce(async (_input, init) => {
        expect(init?.signal).not.toBe(controller.signal);
        expect(init?.signal?.aborted).toBe(false);
        return cleanupResponse();
      });

    await expectStatus(withUploadedVideo(endpoint, apiKey, file, async () => "unexpected", controller.signal), 499);
    expect(fetchMock.mock.calls.at(-1)?.[1]?.method).toBe("DELETE");
  });

  it("cancels during the polling delay and still deletes the known ID", async () => {
    vi.useFakeTimers();
    const controller = new AbortController();
    fetchMock
      .mockResolvedValueOnce(fileResponse({ status: "processing", download_url: undefined }))
      .mockResolvedValueOnce(fileResponse({ status: "processing", download_url: undefined }))
      .mockResolvedValueOnce(cleanupResponse());
    const result = withUploadedVideo(endpoint, apiKey, file, async () => "unexpected", controller.signal);
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    controller.abort();

    await expectStatus(result, 499);
    expect(fetchMock.mock.calls.at(-1)?.[1]?.method).toBe("DELETE");
    expect(vi.getTimerCount()).toBe(0);
  });

  it("maps callback cancellation to 499 while cleanup uses a fresh signal", async () => {
    const controller = new AbortController();
    fetchMock.mockResolvedValueOnce(fileResponse()).mockImplementationOnce(async (_input, init) => {
      expect(init?.signal?.aborted).toBe(false);
      return cleanupResponse();
    });
    const run = async () => {
      controller.abort();
      throw new DOMException("Aborted", "AbortError");
    };

    await expectStatus(withUploadedVideo(endpoint, apiKey, file, run, controller.signal), 499);
  });

  it("caps upload timeout at 60 seconds without a blind retry", async () => {
    vi.useFakeTimers();
    const started = Date.now();
    fetchMock.mockImplementationOnce(abortingFetch);
    const assertion = expectStatus(withUploadedVideo(endpoint, apiKey, file, async () => "unexpected"), 504);
    await vi.runAllTimersAsync();
    await assertion;
    expect(Date.now() - started).toBe(60_000);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("times out and cancels a stalled response body without retaining the pending read", async () => {
    vi.useFakeTimers();
    const cancel = vi.fn();
    const response = new Response(new ReadableStream<Uint8Array>({ cancel }));
    fetchMock.mockResolvedValueOnce(response);
    const assertion = expectStatus(withUploadedVideo(endpoint, apiKey, file, async () => "unexpected"), 504);
    await vi.runAllTimersAsync();
    await assertion;
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(response.body?.locked).toBe(false);
  });

  it("cancels and unlocks a stalled body reader on caller cancellation", async () => {
    vi.useFakeTimers();
    const controller = new AbortController();
    const cancel = vi.fn();
    const response = new Response(new ReadableStream<Uint8Array>({ cancel }));
    fetchMock.mockResolvedValueOnce(response);
    const result = withUploadedVideo(endpoint, apiKey, file, async () => "unexpected", controller.signal);
    await vi.advanceTimersByTimeAsync(0);
    expect(response.body?.locked).toBe(true);
    controller.abort(new Error(apiKey));

    await expectStatus(result, 499);
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(response.body?.locked).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("times out a GET and still cleans up", async () => {
    vi.useFakeTimers();
    fetchMock
      .mockResolvedValueOnce(Response.json({ id: fileId }))
      .mockImplementationOnce(abortingFetch)
      .mockResolvedValueOnce(cleanupResponse());
    const assertion = expectStatus(withUploadedVideo(endpoint, apiKey, file, async () => "unexpected"), 504);
    await vi.runAllTimersAsync();
    await assertion;
    expect(fetchMock.mock.calls.map(([, init]) => init?.method)).toEqual(["POST", "GET", "DELETE"]);
  });

  it("bounds polling to 60 seconds when a file never becomes active", async () => {
    vi.useFakeTimers();
    const started = Date.now();
    fetchMock.mockImplementation(async (_input, init) =>
      init?.method === "DELETE" ? cleanupResponse() : fileResponse({ status: "processing", download_url: undefined }),
    );
    const run = vi.fn(async () => "unexpected");
    const assertion = expectStatus(withUploadedVideo(endpoint, apiKey, file, run), 504);
    await vi.runAllTimersAsync();
    await assertion;

    expect(run).not.toHaveBeenCalled();
    expect(fetchMock.mock.calls.filter(([, init]) => init?.method === "POST")).toHaveLength(1);
    expect(fetchMock.mock.calls.filter(([, init]) => init?.method === "GET").length).toBeLessThanOrEqual(60);
    expect(Date.now() - started).toBeLessThanOrEqual(60_000);
    expect(fetchMock.mock.calls.at(-1)?.[1]?.method).toBe("DELETE");
    expect(vi.getTimerCount()).toBe(0);
  });

  it("caps each GET at the remaining readiness deadline", async () => {
    vi.useFakeTimers();
    const started = Date.now();
    let reads = 0;
    fetchMock.mockImplementation(async (input, init) => {
      if (init?.method === "DELETE") return cleanupResponse();
      if (init?.method === "POST") return Response.json({ id: fileId });
      reads += 1;
      if (reads === 1) {
        return new Promise((resolve) => {
          setTimeout(() => resolve(fileResponse({ status: "processing", download_url: undefined })), 29_000);
        });
      }
      if (reads === 2) {
        return new Promise((resolve) => {
          setTimeout(() => resolve(fileResponse({ status: "processing", download_url: undefined })), 20_000);
        });
      }
      return abortingFetch(input, init);
    });
    const assertion = expectStatus(withUploadedVideo(endpoint, apiKey, file, async () => "unexpected"), 504);
    await vi.runAllTimersAsync();
    await assertion;

    expect(reads).toBe(3);
    expect(Date.now() - started).toBe(60_000);
    expect(fetchMock.mock.calls.at(-1)?.[1]?.method).toBe("DELETE");
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each(["http", "transport", "timeout"])("preserves the callback result despite %s cleanup failure", async (failure) => {
    vi.useFakeTimers();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    fetchMock.mockResolvedValueOnce(fileResponse());
    if (failure === "http") {
      fetchMock.mockResolvedValueOnce(new Response(`raw ${apiKey} ${downloadUrl}`, { status: 500 }));
    } else if (failure === "transport") {
      fetchMock.mockRejectedValueOnce(new Error(`${apiKey} ${downloadUrl} ${fileId}`));
    } else {
      fetchMock.mockImplementationOnce(abortingFetch);
    }
    const result = { output: "preserved" };
    const assertion = expect(withUploadedVideo(endpoint, apiKey, file, async () => result)).resolves.toBe(result);
    await vi.runAllTimersAsync();
    await assertion;

    expect(warn).toHaveBeenCalledTimes(1);
    const log = JSON.stringify(warn.mock.calls);
    expect(log).not.toContain(apiKey);
    expect(log).not.toContain(downloadUrl);
    expect(log).not.toContain(fileId);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("preserves the exact callback error when cleanup also fails", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const failure = new Error("generation failed");
    fetchMock.mockResolvedValueOnce(fileResponse()).mockRejectedValueOnce(new Error(apiKey));

    await expect(withUploadedVideo(endpoint, apiKey, file, async () => { throw failure; })).rejects.toBe(failure);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it("preserves a completed callback result if cancellation occurs before cleanup", async () => {
    const controller = new AbortController();
    fetchMock.mockResolvedValueOnce(fileResponse()).mockImplementationOnce(async (_input, init) => {
      expect(controller.signal.aborted).toBe(true);
      expect(init?.signal?.aborted).toBe(false);
      return cleanupResponse();
    });

    await expect(withUploadedVideo(endpoint, apiKey, file, async () => {
      controller.abort();
      return "completed";
    }, controller.signal)).resolves.toBe("completed");
  });

  it("does not abort an in-progress cleanup when the caller cancels", async () => {
    const controller = new AbortController();
    fetchMock.mockResolvedValueOnce(fileResponse()).mockImplementationOnce(async (_input, init) => {
      controller.abort(new Error(apiKey));
      expect(init?.signal?.aborted).toBe(false);
      return cleanupResponse();
    });

    await expect(withUploadedVideo(endpoint, apiKey, file, async () => "completed", controller.signal)).resolves.toBe("completed");
  });
});
