import { MAX_VIDEO_UPLOAD_BYTES, VIDEO_SECONDS } from "./seed-audio/constants";

export function describeVideoFileProblem(file: Pick<File, "name" | "size" | "type">): string | null {
  if (file.size === 0) return "This video is empty.";
  if (file.size > MAX_VIDEO_UPLOAD_BYTES) return "Video uploads must be at most 4 MB. Use a public URL for larger videos.";
  if (!/\.(mp4|mov)$/i.test(file.name) || !["", "video/mp4", "video/quicktime", "application/octet-stream"].includes(file.type)) {
    return "Choose an MP4 or MOV video.";
  }
  return null;
}

const MAX_CONTAINER_ATOMS = 64;
type ContainerAtom = { type: string; size: number; headerSize: number };

async function readContainerAtom(file: Blob, offset: number, end: number): Promise<ContainerAtom | null> {
  const bytes = new Uint8Array(await file.slice(offset, Math.min(offset + 16, end)).arrayBuffer());
  if (bytes.length < 8) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const declaredSize = view.getUint32(0);
  const headerSize = declaredSize === 1 ? 16 : 8;
  if (bytes.length < headerSize) return null;
  const size = declaredSize === 1 ? view.getBigUint64(8) : BigInt(declaredSize || end - offset);
  if (size < BigInt(headerSize) || size > BigInt(end - offset)) return null;
  return { type: String.fromCharCode(...bytes.slice(4, 8)), size: Number(size), headerSize };
}

async function hasMovieMetadata(file: Blob, offset: number, end: number): Promise<boolean> {
  let hasHeader = false;
  let hasTrack = false;
  for (let count = 0; offset < end && count < MAX_CONTAINER_ATOMS; count += 1) {
    const atom = await readContainerAtom(file, offset, end);
    if (!atom) return false;
    if (atom.type === "mvhd" && atom.size > atom.headerSize) hasHeader = true;
    if (atom.type === "trak" && atom.size > atom.headerSize) hasTrack = true;
    offset += atom.size;
  }
  return offset === end && hasHeader && hasTrack;
}

export async function hasVideoContainer(file: Blob): Promise<boolean> {
  let offset = 0;
  for (let count = 0; offset < file.size && count < MAX_CONTAINER_ATOMS; count += 1) {
    const atom = await readContainerAtom(file, offset, file.size);
    if (!atom) return false;
    if (atom.type === "ftyp") return atom.size >= atom.headerSize + 8;
    if (atom.type === "moov") {
      return hasMovieMetadata(file, offset + atom.headerSize, offset + atom.size);
    }
    offset += atom.size;
  }
  return false;
}

export function describeVideoDurationProblem(seconds: number): string | null {
  return !Number.isFinite(seconds) || seconds < VIDEO_SECONDS.min || seconds > VIDEO_SECONDS.max
    ? `Videos must be ${VIDEO_SECONDS.min}-${VIDEO_SECONDS.max} seconds long.`
    : null;
}

export function readVideoDuration(source: string): Promise<number | null> {
  return new Promise((resolve) => {
    const video = document.createElement("video");
    let settled = false;
    const finish = (seconds: number | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      video.onloadedmetadata = null;
      video.onerror = null;
      video.removeAttribute("src");
      video.load();
      resolve(seconds);
    };
    const timer = setTimeout(() => finish(null), 10_000);
    video.preload = "metadata";
    video.onloadedmetadata = () => finish(Number.isFinite(video.duration) ? video.duration : null);
    video.onerror = () => finish(null);
    video.src = source;
  });
}
