import { describe, expect, it } from "vitest";
import { isConfigured, parseServerEnv } from "./env";

describe("parseServerEnv", () => {
  it("uses defaults and reports not configured when secrets are missing", () => {
    const env = parseServerEnv({});
    expect(isConfigured(env)).toBe(false);
    expect(env.apiKey).toBeUndefined();
    expect(env.model).toBe("dola-seed-audio-1-5-261128");
    expect(env.maxConcurrency).toBe(2);
    expect(env.endpoint).toBe("https://ark.ap-southeast.bytepluses.com/api/v3/contents/generations");
  });

  it("treats empty strings as unset", () => {
    const env = parseServerEnv({ ARK_API_KEY: "", SEED_AUDIO_API_KEY: "", SEED_AUDIO_MODEL: "", SEED_AUDIO_MAX_CONCURRENCY: "" });
    expect(isConfigured(env)).toBe(false);
    expect(env.model).toBe("dola-seed-audio-1-5-261128");
    expect(env.maxConcurrency).toBe(2);
  });

  it.each(["ARK_API_KEY", "SEED_AUDIO_API_KEY"])("is configured with only %s and the default model", (name) => {
    const env = parseServerEnv({ [name]: "test-key" });
    expect(isConfigured(env)).toBe(true);
    expect(env.apiKey).toBe("test-key");
    expect(env.model).toBe("dola-seed-audio-1-5-261128");
  });

  it("prefers the ModelArk key over the legacy key", () => {
    const env = parseServerEnv({ ARK_API_KEY: " ark-test-key ", SEED_AUDIO_API_KEY: "legacy-test-key" });
    expect(env.apiKey).toBe("ark-test-key");
  });

  it.each([undefined, "", " \t\n "])("falls back to the legacy key when the ModelArk key is %j", (key) => {
    const env = parseServerEnv({ ARK_API_KEY: key, SEED_AUDIO_API_KEY: " legacy-test-key " });
    expect(env.apiKey).toBe("legacy-test-key");
    expect(isConfigured(env)).toBe(true);
  });

  it("treats whitespace-only keys and model as unset", () => {
    const env = parseServerEnv({ ARK_API_KEY: " \t ", SEED_AUDIO_API_KEY: "\n ", SEED_AUDIO_MODEL: "  " });
    expect(env.apiKey).toBeUndefined();
    expect(env.model).toBe("dola-seed-audio-1-5-261128");
    expect(isConfigured(env)).toBe(false);
  });

  it.each(["ep-1", "dola-custom-model"])("preserves the explicit model override %s", (model) => {
    const env = parseServerEnv({ ARK_API_KEY: "test-key", SEED_AUDIO_MODEL: ` ${model} ` });
    expect(env.model).toBe(model);
    expect(isConfigured(env)).toBe(true);
  });

  it("preserves a legacy key and endpoint ID configuration", () => {
    const env = parseServerEnv({ SEED_AUDIO_API_KEY: "legacy-test-key", SEED_AUDIO_MODEL: "ep-1" });
    expect(env.apiKey).toBe("legacy-test-key");
    expect(env.model).toBe("ep-1");
    expect(isConfigured(env)).toBe(true);
  });

  it("does not treat an explicit model as configured without a key", () => {
    expect(isConfigured(parseServerEnv({ SEED_AUDIO_MODEL: "ep-1" }))).toBe(false);
  });

  it("preserves an explicit endpoint", () => {
    const endpoint = "https://example.test/api/v3/contents/generations";
    expect(parseServerEnv({ SEED_AUDIO_ENDPOINT: endpoint }).endpoint).toBe(endpoint);
  });

  it("merges extra audio hosts and normalises case", () => {
    const env = parseServerEnv({ SEED_AUDIO_AUDIO_HOSTS: " Media.Example.com ,, cdn.test" });
    expect(env.audioHostSuffixes).toEqual([".volces.com", ".bytepluses.com", "media.example.com", "cdn.test"]);
  });

  it("rejects invalid concurrency and endpoint values", () => {
    expect(() => parseServerEnv({ SEED_AUDIO_MAX_CONCURRENCY: "0" })).toThrow();
    expect(() => parseServerEnv({ SEED_AUDIO_ENDPOINT: "not-a-url" })).toThrow();
  });
});
