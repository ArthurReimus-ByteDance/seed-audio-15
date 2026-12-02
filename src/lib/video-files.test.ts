import { describe, expect, it } from "vitest";
import { MAX_VIDEO_UPLOAD_BYTES } from "./seed-audio/constants";
import { describeVideoFileProblem, describeVideoDurationProblem, hasVideoContainer } from "./video-files";

function atom(type: string, payload = new Uint8Array(), extended = false): Uint8Array<ArrayBuffer> {
  const headerSize = extended ? 16 : 8;
  const bytes = new Uint8Array(headerSize + payload.length);
  const header = new DataView(bytes.buffer);
  header.setUint32(0, extended ? 1 : bytes.length);
  bytes.set(new TextEncoder().encode(type), 4);
  if (extended) header.setBigUint64(8, BigInt(bytes.length));
  bytes.set(payload, headerSize);
  return bytes;
}

const movie = () => atom("moov", new Uint8Array([
  ...atom("mvhd", new Uint8Array(4)),
  ...atom("trak", new Uint8Array(4)),
]));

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
    expect(await hasVideoContainer(new Blob([atom("ftyp", new TextEncoder().encode("isom0000"))]))).toBe(true);
    expect(await hasVideoContainer(new Blob(["not a video"]))).toBe(false);
    expect(await hasVideoContainer(new Blob())).toBe(false);
  });

  it("accepts MOV movie metadata without an optional ftyp atom", async () => {
    expect(await hasVideoContainer(new Blob([movie(), atom("mdat", new Uint8Array(32))]))).toBe(true);
    expect(await hasVideoContainer(new Blob([atom("wide"), atom("mdat", new Uint8Array(100_000)), movie()]))).toBe(true);
  });

  it("accepts well-formed padding and extended-size atoms", async () => {
    expect(await hasVideoContainer(new Blob([atom("free"), atom("ftyp", new Uint8Array(8), true)]))).toBe(true);
    const terminalMovie = movie();
    new DataView(terminalMovie.buffer).setUint32(0, 0);
    expect(await hasVideoContainer(new Blob([terminalMovie]))).toBe(true);
  });

  it("rejects truncated, undersized and out-of-bounds atom declarations", async () => {
    for (const size of [1, 7, 64]) {
      const bytes = atom("ftyp", new Uint8Array(8));
      new DataView(bytes.buffer).setUint32(0, size);
      expect(await hasVideoContainer(new Blob([bytes]))).toBe(false);
    }
    const oversized = atom("ftyp", new Uint8Array(8), true);
    new DataView(oversized.buffer).setBigUint64(8, 2n ** 63n);
    expect(await hasVideoContainer(new Blob([oversized]))).toBe(false);
    expect(await hasVideoContainer(new Blob([atom("ftyp")]))).toBe(false);
  });

  it("rejects fake movie metadata, missing video containers and excessive atom chains", async () => {
    expect(await hasVideoContainer(new Blob([atom("moov", new TextEncoder().encode("not a movie"))]))).toBe(false);
    expect(await hasVideoContainer(new Blob([atom("moov", atom("mvhd", new Uint8Array(4)))]))).toBe(false);
    expect(await hasVideoContainer(new Blob([atom("mdat", new Uint8Array(32))]))).toBe(false);
    expect(await hasVideoContainer(new Blob([...Array.from({ length: 1_000 }, () => atom("free")), movie()]))).toBe(false);
  });

  it("accepts duration boundaries and rejects invalid durations", () => {
    expect(describeVideoDurationProblem(4)).toBeNull();
    expect(describeVideoDurationProblem(360)).toBeNull();
    for (const value of [0, 3.99, 360.01, NaN, Infinity]) {
      expect(describeVideoDurationProblem(value)).toMatch(/4-360 seconds/);
    }
  });
});
