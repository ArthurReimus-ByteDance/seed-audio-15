# Seed Audio Studio

A standalone Next.js web app for **Seed Audio 1.5** on BytePlus ModelArk: text to audio, reference voices, video to audio, video dubbing, SRT subtitles and stem separation.

## Requirements

- Node.js 20.9 or newer and npm.
- **ffmpeg is optional** and only needed for the dubbed-video option. The app runs it as a short-lived command inside the same environment as the server, so **no separate container or service is needed**. The server looks for `FFMPEG_PATH`, then `ffmpeg` on `PATH`, then the bundled `ffmpeg-static` binary, so it works out of the box locally and on Vercel. Without any of them the option is disabled and everything else works.

## Run it

```bash
npm install
cp .env.example .env.local
npm run dev
```

Set `ARK_API_KEY` in `.env.local` to your ModelArk API key. The supplied guide confirms `dola-seed-audio-1-5-261128` as the model ID; it is now the default, so no model setting is required. The key stays on the server and is never sent to the browser. Open http://localhost:3000.

| Variable | Purpose | Default |
|-|-|-|
| `ARK_API_KEY` | ModelArk API key; takes precedence over `SEED_AUDIO_API_KEY` | required unless legacy key is set |
| `SEED_AUDIO_API_KEY` | Legacy key variable, used only when `ARK_API_KEY` is unset or blank | unset |
| `SEED_AUDIO_MODEL` | Optional explicit model or endpoint ID (`ep-...`); existing overrides are preserved | `dola-seed-audio-1-5-261128` |
| `SEED_AUDIO_ENDPOINT` | Generation URL | BytePlus ap-southeast |
| `SEED_AUDIO_AUDIO_HOSTS` | Extra hosts the audio proxy may fetch from (https only), comma separated | `.volces.com`, `.bytepluses.com` |
| `FFMPEG_PATH` | Path to an ffmpeg binary that overrides `PATH` and the bundled one | auto |
| `STUDIO_ACCESS_CODE` | The app password. When set, every page and API route requires it (httpOnly session cookie). In production the app refuses to serve (503) while it is unset | required in production |
| `STUDIO_ALLOW_OPEN` | Set to `true` to serve a production build without a password, for example on a private network | off |

**Configuration precedence:** after trimming whitespace, use `ARK_API_KEY`, then `SEED_AUDIO_API_KEY`; at least one must be nonempty. Use a nonempty `SEED_AUDIO_MODEL` override before the default model. `ARK_MODEL` is not supported. The generation endpoint remains `https://ark.ap-southeast.bytepluses.com/api/v3/contents/generations`, with the existing `SEED_AUDIO_ENDPOINT` override unchanged.

**Existing installations:** no secret files are rewritten. An existing `SEED_AUDIO_MODEL=ep-...` continues to select that endpoint; unset it or explicitly change it to use the new default. Next.js resolves each variable from the process environment before `.env.local` and `.env`, so check deployment settings as well as local files. Restart or redeploy after configuration changes. These settings apply to the web app; the Python helper and agent skills are not migrated here.

Activate the model in ModelArk before using the API key. Integration contract: [Seed Audio 1.5 integration guide](https://bytedance.larkoffice.com/wiki/IaAtwbHcuiGEoekYIa8cunhRnAg).

### Local video uploads

**Video to Audio** and **Video Dubbing** accept local MP4/MOV files up to **4 MB (4,000,000 bytes)**. Select Upload video, preview the source, then Generate. Larger videos still use the existing public URL or authorized `tos://` input. SRT remains URL-only because ModelArk Files API rejects SRT uploads.

The local file stays in memory until generation. Each take and retry uploads its own copy through the server to ModelArk Files API with `purpose=agent`, resolves an active file's complete HTTPS download URL, and passes that URL to Seed Audio. Uploads start after queue admission. The Files endpoint is derived from `SEED_AUDIO_ENDPOINT` as its sibling `/files` resource; the key stays server-side. No separate bucket or service is required.

The complete video multipart body is capped at 4.5 MB, including request metadata and inline reference audio. Use reference-audio URLs when they cannot fit alongside the video. Source files, Files IDs and temporary input URLs are not persisted in drafts or History. Runtime jobs retain the original file for retry, reuse and optional FFmpeg muxing; refresh requires selecting it again. Executable cURL previews are unavailable for local-video requests.

Server-owned files are deleted on completion, failure or cancellation using an independent bounded cleanup request. Cleanup is best effort, does not prove provider processing stopped, and cannot run after forced server termination; files also receive a 25-hour retention expiry. Uploads with unknown outcomes are never blindly retried. If uploading both the original video and dubbed audio for muxing exceeds the request cap, download the audio and combine it locally.

### SRT and additional outputs

On **Video Dubbing**, enter a **Target-language SRT URL** to skip translation and dub the supplied text. Select the matching target language. The public URL must serve UTF-8 SRT with each segment at most 15 seconds; the service validates the file contents. Local subtitle uploads are not supported. Remove glossary terms before supplying SRT, as `custom_subtitle` and `glossaries` are mutually exclusive. Dialogue enhancement supports `off`, `low`, `medium` and `high`.

Use **Additional outputs** to request SRT, JSONL or a generated MP4. Video Dubbing also offers source-language SRT and JSONL. Video modes request SRT by default; deselect it for audio-only output. The payload uses `include` and `dubbing_config.custom_subtitle: { "format": "srt", "url": "https://..." }`.

Results provide separate target/source subtitle downloads and video playback. Successfully downloaded files are saved in IndexedDB and remain downloadable from History after reloading or upstream URL expiry. Missing or failed optional outputs show warnings while preserving audio. A failed optional download can be retried from its result link before expiry; it is not saved to history.

### Copy as cURL

The exported command requires a POSIX shell, `curl`, and Node.js on `PATH`. Export the key and any overrides into that shell's environment; the command does not load `.env.local` or `.env` automatically. It uses the same key precedence, model default and endpoint as the web app. JSON is passed through a quoted heredoc and Node's JSON serializer, preserving apostrophes, dollar signs, backticks, backslashes and newlines without evaluating prompt text as shell code.

Model IDs remain hidden in previews, and inline uploads remain redacted placeholders. Replace those placeholders with accessible media URLs or valid data URIs before executing the command.

## Features

- **Dubbed video:** on Video Dubbing, optionally combine the dub with the original video into an mp4 that already has the new audio in place (the picture is copied, not re-encoded, when possible).
- **Five modes:** text to audio (optionally with one reference image), reference voice (1-6 clips), video to audio, video dubbing (30 languages, glossary) and stem separation, with every documented output option (format, sample rate, speed, volume, pitch) and quick presets.
- **Prompt tooling from the Seed Audio prompt guide:** a live prompt check (vague terms, missing exclusions, read-aloud guard, music balance, `@AudioN` tag mismatches, timeline timing and overlaps), a toolkit (voice designer, sound and music vocabulary, vocal actions, recording constraints, stem tracks), a timeline script builder, a prompt library and saved prompts with JSON export and import.
- **Reference audio handling:** drag and drop, microphone recording, automatic conversion of m4a, ogg, flac and webm to wav, trimming to 30 s, reordering, character labels and one-click tag insertion.
- **Jobs:** several generations at once and multiple takes per prompt, queued server-side. Jobs survive navigation, can be cancelled (which cancels the upstream request) and retried.
- **Developer tools:** exact request preview, copy as cURL, and the raw response of every result.
- **Players and history:** waveform players with speed control where only one plays at a time, and a local history with replay, re-run and download.
- **Shared API rules:** prompts contain the spoken line, dubbing omits a source language, and a reference image works only with plain text prompts. The API Reference page explains the integration.
- **Validation:** one set of rules shared by the form and the server. Clip lengths (2-30 s, 2-360 s for separation), total reference length, request size and prompt-check errors block submission and appear live next to the field.

## Scripts

| Command | What it does |
|-|-|
| `npm run dev` | Dev server |
| `npm run build` / `npm start` | Production build and server |
| `npm test` | Vitest unit tests |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run lint` | ESLint |

## How it works

```mermaid
flowchart LR
  UI[Studio UI<br/>React Query + zod] -->|POST /api/generate| Gen[Route handler]
  Gen -->|validate and queue| Up[BytePlus Seed Audio]
  Up -->|presigned audio URLs| Gen
  Gen -->|proxied URLs| UI
  UI -->|GET /api/audio| Proxy[Audio proxy<br/>host allowlist]
  Proxy --> Up
  UI --> Store[(localStorage + IndexedDB)]
```

- **Server-side key.** `/api/generate` validates the request with the shared zod schema, builds the upstream payload, and queues calls to Seed Audio.
- **Output proxy.** Generated audio, subtitle and video files are served through `/api/audio`, which only fetches `https` URLs on allowlisted hosts and never follows redirects.
- **Browser storage.** History metadata lives in `localStorage` and downloaded files in IndexedDB, because the API's presigned links expire. Nothing is stored on the server.
- **Access control.** A production build refuses to serve until `STUDIO_ACCESS_CODE` is set, because otherwise anyone who can reach the deployment could spend the configured key. Local development (`npm run dev`) stays open unless you set a code. The code gate is a single shared secret, not per-user accounts, and it has no brute-force lockout, so put it behind your own access control for anything public.
- **Dubbed video security.** `/api/mux` downloads the original video on the server, so it accepts only public `https` URLs, refuses private, loopback and cloud-metadata addresses (including after redirects), caps the download at 200 MB, passes ffmpeg its arguments without a shell, and always deletes its temporary files.
- **Request size.** The API limits requests to 64 MB, so large uploads are validated against that before sending. Prefer public URLs for big files.

## Deploying to Vercel

Set `ARK_API_KEY` and `STUDIO_ACCESS_CODE` in the Vercel project settings. `SEED_AUDIO_API_KEY` still works as a fallback, and `SEED_AUDIO_MODEL` is only needed to override the default model.

| Area | On Vercel |
|-|-|
| Generation, audio proxy, access gate | Work unchanged. Generation routes set `maxDuration = 300`, the Hobby maximum; raise it to 800 on Pro for very long jobs. |
| Dubbed video | Works. `ffmpeg-static` is bundled into `/api/mux` and `/api/status` (see `next.config.ts`). The dub audio is fetched by the server from its signed URL, so only the video link crosses the wire. Videos are capped at 200 MB and work in the writable `/tmp` (500 MB). |
| Uploads | Vercel rejects request bodies over 4.5 MB, so the form blocks larger uploaded clips and images and asks for a public URL instead. URLs have no such limit. |
| Licence | `ffmpeg-static` ships a GPL build of ffmpeg. Check that it suits how you distribute the app. |

### CI and deploys

- `.github/workflows/ci.yml` runs lint, type check, tests and the build, plus the Python helper tests, on every pull request and push to `main`.
- `.github/workflows/deploy.yml` deploys `main` to production with the Vercel CLI after CI passes. It needs the repository secret `VERCEL_TOKEN` and the repository variables `VERCEL_ORG_ID` and `VERCEL_PROJECT_ID`, and skips itself when the token is missing.
- On a Hobby plan Vercel blocks deployments whose git commit author is not the account owner. `deploy.yml` therefore removes `.git` before deploying, and a manual deploy from a clean export has the same effect. Link the commit author's GitHub account to your Vercel account to avoid this.
- Alternatively, install the Vercel GitHub app for the repository and run `vercel git connect`. Vercel then deploys every push and creates previews for pull requests, and `deploy.yml` can be deleted.

## Project layout

| Path | Contents |
|-|-|
| `src/app` | Pages (`/`, `/studio/*`, `/library`, `/history`) and API routes |
| `src/lib/seed-audio` | Shared constants, zod schemas, payload builder |
| `src/server` | Server-only env, limiter, upstream client, audio URL policy |
| `src/components` | Studio forms, waveform player, library, history, shell |
| `src/stores` | Zustand stores (history, preferences, transient draft) |
| `.agents/skills` | Agent skills: `seed-audio-api` and `seed-audio-prompt-15` |
| `tests/` | Unit tests for the Python helper script |
