import { MAX_VIDEO_UPLOAD_BYTES, VIDEO_SECONDS } from "./seed-audio/constants";

export function describeVideoFileProblem(file: Pick<File, "name" | "size" | "type">): string | null {
  if (file.size === 0) return "This video is empty.";
  if (file.size > MAX_VIDEO_UPLOAD_BYTES) return "Video uploads must be at most 4 MB. Use a public URL for larger videos.";
  if (!/\.(mp4|mov)$/i.test(file.name) || !["", "video/mp4", "video/quicktime", "application/octet-stream"].includes(file.type)) {
    return "Choose an MP4 or MOV video.";
  }
  return null;
}

export async function hasVideoContainer(file: Blob): Promise<boolean> {
  const header = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  return header.length === 12 && String.fromCharCode(...header.slice(4, 8)) === "ftyp";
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
