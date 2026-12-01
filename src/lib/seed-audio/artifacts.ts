import type { OutputInclude } from "./constants";
import type { GeneratedArtifact } from "./schemas";

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function outputUrl(value: unknown): string | null {
  const raw = record(value) ? value.url : value;
  if (typeof raw !== "string" || !URL.canParse(raw)) return null;
  const url = new URL(raw);
  return /^https?:$/.test(url.protocol) && !url.username && !url.password ? raw : null;
}

export function normalizeArtifacts(
  input: Record<string, unknown>,
  toProxyUrl: (url: string) => string,
  requested: OutputInclude[] = [],
) {
  const content = { ...input };
  const artifacts: GeneratedArtifact[] = [];
  const warnings: string[] = [];
  const add = (value: unknown, kind: GeneratedArtifact["kind"], format: GeneratedArtifact["format"]) => {
    const url = outputUrl(value);
    if (!url) return value;
    const proxied = toProxyUrl(url);
    artifacts.push({ kind, format, url: proxied });
    return record(value) ? { ...value, url: proxied } : proxied;
  };

  if (content.video_url !== undefined) {
    content.video_url = add(content.video_url, "video", "mp4");
    if (!artifacts.length) warnings.push("Seed Audio returned an unreadable video output.");
  }
  for (const kind of ["subtitles", "subtitles_source"] as const) {
    const value = content[kind];
    if (value === undefined) continue;
    const before = artifacts.length;
    if (Array.isArray(value)) {
      content[kind] = value.map((file) =>
        record(file) && (file.format === "srt" || file.format === "jsonl") ? add(file, kind, file.format) : file,
      );
    } else if (record(value)) {
      content[kind] = Object.fromEntries(Object.entries(value).map(([format, file]) => [
        format, format === "srt" || format === "jsonl" ? add(file, kind, format) : file,
      ]));
    }
    if (artifacts.length === before) warnings.push(`Seed Audio returned an unreadable ${kind} output.`);
  }
  for (const output of requested) {
    const found = artifacts.some((artifact) =>
      output === "video_url" ? artifact.kind === "video" : `${artifact.kind}.${artifact.format}` === output,
    );
    if (!found) warnings.push(`Seed Audio did not return the requested ${output} output.`);
  }
  return { content, artifacts, warnings };
}

export function artifactLabel(artifact: Pick<GeneratedArtifact, "kind" | "format">): string {
  if (artifact.kind === "video") return "Video MP4";
  return `${artifact.kind === "subtitles_source" ? "Source subtitles" : "Subtitles"} ${artifact.format.toUpperCase()}`;
}

export function artifactFileName(artifact: Pick<GeneratedArtifact, "kind" | "format">, prefix = "seed-audio"): string {
  return `${prefix}-${artifact.kind.replaceAll("_", "-")}.${artifact.format}`;
}
