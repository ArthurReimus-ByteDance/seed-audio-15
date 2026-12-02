import { describe, expect, it } from "vitest";
import { readBoundedBody, readMultipartBody } from "./request-body";

describe("bounded request bodies", () => {
  it("accepts exact boundaries without a declared length", async () => {
    const request = new Request("http://localhost", { method: "POST", body: "1234" });
    expect(await (await readBoundedBody(request, 4)).text()).toBe("1234");
  });

  it("rejects oversized actual bodies and dishonest declared lengths", async () => {
    const request = new Request("http://localhost", { method: "POST", body: "12345", headers: { "content-length": "1" } });
    await expect(readBoundedBody(request, 4)).rejects.toMatchObject({ status: 413 });
  });

  it("rejects oversized declared bodies before parsing", async () => {
    const request = new Request("http://localhost", { method: "POST", body: "1", headers: { "content-length": "5" } });
    await expect(readBoundedBody(request, 4)).rejects.toMatchObject({ status: 413 });
  });

  it("parses bounded multipart without a content-length header", async () => {
    const form = new FormData();
    form.append("request", JSON.stringify({ mode: "video-translation" }));
    form.append("video", new File(["ftyp"], "v.mp4", { type: "video/mp4" }));
    const request = new Request("http://localhost", { method: "POST", body: form });
    const parsed = await readMultipartBody(request, 2048);
    expect(parsed.get("video")).toBeInstanceOf(File);
  });

  it("reports malformed multipart and already cancelled requests", async () => {
    const bad = new Request("http://localhost", { method: "POST", body: "bad", headers: { "content-type": "multipart/form-data" } });
    await expect(readMultipartBody(bad, 2048)).rejects.toMatchObject({ status: 400 });
    const controller = new AbortController();
    controller.abort();
    const cancelled = new Request("http://localhost", { method: "POST", body: "1", signal: controller.signal });
    await expect(readBoundedBody(cancelled, 4)).rejects.toMatchObject({ status: 499 });
  });

  it("cancels and unlocks a stalled stream when the caller disconnects", async () => {
    const controller = new AbortController();
    let cancelled = false;
    const stream = new ReadableStream<Uint8Array>({ cancel: () => { cancelled = true; } });
    const request = new Request("http://localhost", { method: "POST", body: stream, signal: controller.signal, duplex: "half" } as RequestInit);
    const pending = readBoundedBody(request, 4);
    controller.abort();
    await expect(pending).rejects.toMatchObject({ status: 499 });
    expect(cancelled).toBe(true);
    expect(stream.locked).toBe(false);
  });
});
