import { NextResponse } from "next/server";
import { buildUpstreamPayload } from "@/lib/seed-audio/payload";
import { generateRequestSchema } from "@/lib/seed-audio/schemas";
import { MAX_VIDEO_MULTIPART_BYTES, MAX_VIDEO_UPLOAD_BYTES } from "@/lib/seed-audio/constants";
import { hasUploadedVideo, resolveUploadedVideo } from "@/lib/seed-audio/video-source";
import { describeVideoFileProblem, hasVideoContainer } from "@/lib/video-files";
import { withUploadedVideo } from "@/server/ark-files";
import { getServerEnv, isConfigured } from "@/server/env";
import { getRequestLimitBytes } from "@/server/limits";
import { getLimiter } from "@/server/limiter";
import { callSeedAudio, UpstreamError } from "@/server/upstream";
import { readBoundedBody, readMultipartBody } from "@/server/request-body";

export const maxDuration = 300;

const toProxyUrl = (upstreamUrl: string) => `/api/audio?src=${encodeURIComponent(upstreamUrl)}`;

export async function POST(request: Request) {
  const env = getServerEnv();
  if (!isConfigured(env)) {
    return NextResponse.json(
      { error: "Seed Audio is not configured on the server. Set ARK_API_KEY (preferred) or SEED_AUDIO_API_KEY (legacy fallback) to a ModelArk API key." },
      { status: 503 },
    );
  }

  let body: unknown;
  let videoFile: File | undefined;
  try {
    if (request.headers.get("content-type")?.startsWith("multipart/form-data")) {
      const form = await readMultipartBody(request, Math.min(getRequestLimitBytes(), MAX_VIDEO_MULTIPART_BYTES));
      const metadata = form.get("request");
      const video = form.get("video");
      if (form.getAll("request").length !== 1 || form.getAll("video").length !== 1 ||
          [...form.keys()].some((key) => key !== "request" && key !== "video") || typeof metadata !== "string" || !(video instanceof File)) {
        throw new UpstreamError("Send one video and one request field", 400);
      }
      const problem = describeVideoFileProblem(video);
      if (problem) throw new UpstreamError(problem, video.size > MAX_VIDEO_UPLOAD_BYTES ? 413 : 400);
      if (!(await hasVideoContainer(video))) throw new UpstreamError("The uploaded file is not an MP4 or MOV container", 400);
      videoFile = video;
      body = JSON.parse(metadata);
    } else {
      body = await (await readBoundedBody(request, getRequestLimitBytes())).json();
    }
  } catch (error) {
    if (error instanceof UpstreamError) return NextResponse.json({ error: error.message }, { status: error.status });
    return NextResponse.json({ error: "Request body must be valid JSON" }, { status: 400 });
  }

  const parsed = generateRequestSchema.safeParse(body);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((issue) => ({ path: issue.path.join("."), message: issue.message }));
    return NextResponse.json({ error: issues[0]?.message ?? "Invalid request", issues }, { status: 400 });
  }

  if (hasUploadedVideo(parsed.data) !== Boolean(videoFile)) {
    return NextResponse.json({ error: "An upload source requires a video file; URL sources must not include a file" }, { status: 400 });
  }
  try {
    const result = await getLimiter(env.maxConcurrency).run(async () => {
      if (request.signal.aborted) throw new UpstreamError("Request cancelled", 499);
      const generate = (videoUrl?: string) => {
        const resolved = videoUrl ? resolveUploadedVideo(parsed.data, videoUrl) : parsed.data;
        return callSeedAudio(env.endpoint, env.apiKey, buildUpstreamPayload(env.model, resolved), toProxyUrl, request.signal);
      };
      return videoFile
        ? withUploadedVideo(new URL("../files", env.endpoint).href, env.apiKey, videoFile, generate, request.signal)
        : generate();
    });
    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof UpstreamError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return NextResponse.json({ error: "Unexpected server error" }, { status: 500 });
  }
}
