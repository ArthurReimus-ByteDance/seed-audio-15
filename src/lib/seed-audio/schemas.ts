import { z } from "zod";
import {
  DIALOGUE_ENHANCEMENTS,
  IMAGE_FORMATS,
  INLINE_AUDIO_FORMATS,
  MAX_GLOSSARY_ENTRIES,
  MAX_IMAGE_BYTES,
  MAX_INLINE_AUDIO_BYTES,
  MAX_PROMPT_LENGTH,
  MAX_REFERENCE_AUDIOS,
  OGG_OPUS_SAMPLE_RATE,
  OUTPUT_FORMATS,
  OUTPUT_INCLUDES,
  RATE_LIMITS,
  SAMPLE_RATES,
  TRANSLATION_LANGUAGES,
} from "./constants";

const MAX_DATA_URI_LENGTH = Math.ceil((MAX_INLINE_AUDIO_BYTES * 4) / 3) + 128;
const INLINE_AUDIO_PATTERN = new RegExp(`^data:audio/(${INLINE_AUDIO_FORMATS.join("|")});base64,[A-Za-z0-9+/=]+$`);
const LANGUAGE_CODES = TRANSLATION_LANGUAGES.map(({ code }) => code) as [string, ...string[]];

export const audioSourceSchema = z
  .string()
  .trim()
  .refine((value) => /^https?:\/\/\S+$/.test(value) || INLINE_AUDIO_PATTERN.test(value), {
    message: "Use a public http(s) URL or an uploaded wav/mp3 file",
  })
  .refine((value) => value.length <= MAX_DATA_URI_LENGTH, { message: "Audio exceeds the 15 MB limit" });

const MAX_IMAGE_DATA_URI_LENGTH = Math.ceil((MAX_IMAGE_BYTES * 4) / 3) + 128;
const INLINE_IMAGE_PATTERN = new RegExp(`^data:image/(${IMAGE_FORMATS.join("|")});base64,[A-Za-z0-9+/=]+$`);

export const imageSourceSchema = z
  .string()
  .trim()
  .refine((value) => /^https?:\/\/\S+$/.test(value) || INLINE_IMAGE_PATTERN.test(value), {
    message: "Use a public http(s) URL or an uploaded image (jpeg, png, webp, bmp, tiff, gif, heic or heif)",
  })
  .refine((value) => value.length <= MAX_IMAGE_DATA_URI_LENGTH, { message: "Image exceeds the 10 MB limit" });

const videoUrlSchema = z
  .string()
  .trim()
  .refine((value) => /^https?:\/\/\S+$/.test(value) || /^tos:\/\/\S+$/.test(value), {
    message: "Use a public http(s) URL or a tos:// URI",
  });

export const videoSourceSchema = z.union([
  videoUrlSchema,
  z.strictObject({ type: z.literal("upload") }),
], { error: "Use a public http(s) URL, a tos:// URI, or upload a video" });

const rateField = (name: keyof typeof RATE_LIMITS) =>
  z.number().int().min(RATE_LIMITS[name].min).max(RATE_LIMITS[name].max).optional();

export const audioConfigSchema = z
  .object({
    outputFormat: z.enum(OUTPUT_FORMATS).optional(),
    sampleRate: z
      .number()
      .refine((value) => (SAMPLE_RATES as readonly number[]).includes(value), { message: "Unsupported sample rate" })
      .optional(),
    speechRate: rateField("speechRate"),
    loudnessRate: rateField("loudnessRate"),
    pitchRate: rateField("pitchRate"),
  })
  .refine((config) => config.outputFormat !== "ogg_opus" || config.sampleRate === undefined || config.sampleRate === OGG_OPUS_SAMPLE_RATE, {
    path: ["sampleRate"],
    message: "ogg_opus supports only 48000 Hz",
  });

const promptSchema = z
  .string()
  .trim()
  .min(1, "Write a prompt first")
  .max(MAX_PROMPT_LENGTH, `Prompt must be at most ${MAX_PROMPT_LENGTH} characters`);

const config = audioConfigSchema.default({});
const include = z.array(z.enum(OUTPUT_INCLUDES)).max(OUTPUT_INCLUDES.length).optional();

const textToAudioSchema = z.object({ mode: z.literal("text-to-audio"), prompt: promptSchema, referenceImage: imageSourceSchema.optional(), config, include });

const referenceVoiceSchema = z.object({
  mode: z.literal("reference-voice"),
  prompt: promptSchema,
  referenceAudios: z.array(audioSourceSchema).min(1, "Add at least one reference clip").max(MAX_REFERENCE_AUDIOS),
  config,
  include,
});

const videoToAudioSchema = z.object({
  mode: z.literal("video-to-audio"),
  prompt: promptSchema,
  referenceVideo: videoSourceSchema,
  referenceAudios: z.array(audioSourceSchema).max(MAX_REFERENCE_AUDIOS).default([]),
  config,
  include,
});

const glossarySchema = z.object({
  source: z.string().trim().min(1, "Source term is required"),
  target: z.string().trim().min(1, "Target term is required"),
});

const videoTranslationSchema = z.object({
  mode: z.literal("video-translation"),
  video: videoSourceSchema,
  targetLanguage: z.enum(LANGUAGE_CODES, { error: "Choose a target language" }),
  glossaries: z.array(glossarySchema).max(MAX_GLOSSARY_ENTRIES).default([]),
  customSubtitle: z.object({
    format: z.literal("srt"),
    url: z.string().trim().pipe(z.httpUrl()).refine((value) => {
      if (!URL.canParse(value)) return false;
      const url = new URL(value);
      return !url.username && !url.password;
    }, "Use a public SRT URL without embedded credentials"),
  }).optional(),
  dialogueEnhancement: z.enum(DIALOGUE_ENHANCEMENTS).optional(),
  config,
  include,
});

const stemSeparationSchema = z.object({
  mode: z.literal("stem-separation"),
  prompt: promptSchema,
  audio: audioSourceSchema,
  config,
  include,
});

export const generateRequestSchema = z.discriminatedUnion("mode", [
  textToAudioSchema,
  referenceVoiceSchema,
  videoToAudioSchema,
  videoTranslationSchema,
  stemSeparationSchema,
]).superRefine((request, context) => {
  if (request.mode === "video-translation" && request.customSubtitle && request.glossaries.length > 0) {
    context.addIssue({ code: "custom", path: ["customSubtitle"], message: "Custom SRT and glossary terms cannot be used together" });
  }
  for (const output of request.include ?? []) {
    if (request.mode === "stem-separation" ||
      (output === "video_url" && request.mode !== "video-translation" && request.mode !== "video-to-audio") ||
      (output.startsWith("subtitles_source.") && request.mode !== "video-translation")) {
      context.addIssue({ code: "custom", path: ["include"], message: "This output is not available for the selected mode" });
    }
  }
});

export type AudioConfig = z.infer<typeof audioConfigSchema>;
export type GenerateRequest = z.infer<typeof generateRequestSchema>;
export type GenerateRequestInput = z.input<typeof generateRequestSchema>;

export const generatedAudioSchema = z.object({
  url: z.string(),
  type: z.string().optional(),
  description: z.string().optional(),
});

export const generatedArtifactSchema = z.object({
  kind: z.enum(["video", "subtitles", "subtitles_source"]),
  format: z.enum(["mp4", "srt", "jsonl"]),
  url: z.string().min(1),
});
export type GeneratedArtifact = z.infer<typeof generatedArtifactSchema>;

export const upstreamResponseSchema = z.object({
  id: z.string().optional(),
  model: z.string().optional(),
  created: z.number().optional(),
  content: z.object({ audios: z.array(generatedAudioSchema).min(1) }).passthrough(),
  output_format: z.string().optional(),
  usage: z.record(z.string(), z.unknown()).optional(),
});

export const generateResultSchema = z.object({
  id: z.string().nullable(),
  model: z.string().nullable(),
  created: z.number().nullable(),
  outputFormat: z.string(),
  usage: z.record(z.string(), z.unknown()).nullable(),
  audios: z.array(generatedAudioSchema).min(1),
  artifacts: z.array(generatedArtifactSchema).optional(),
  warnings: z.array(z.string()).optional(),
  raw: z.record(z.string(), z.unknown()),
});

export type GenerateResult = z.infer<typeof generateResultSchema>;
export type GeneratedAudio = z.infer<typeof generatedAudioSchema>;

export const statusSchema = z.object({
  configured: z.boolean(),
  maxConcurrency: z.number(),
  inFlight: z.number(),
  queued: z.number(),
  endpointHost: z.string(),
  modelHint: z.string().nullable(),
  accessGate: z.boolean(),
  ffmpeg: z.boolean(),
  maxRequestBytes: z.number(),
});

export type ServiceStatus = z.infer<typeof statusSchema>;
