import { execFileSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import { previewPayload, redactInline, toCurl } from "./inspect";

function executeCurl(payload: { model: string }, env: Record<string, string> = {}, shell = "/bin/sh") {
  const script = [
    `curl() { node -e 'process.stdout.write(JSON.stringify({ args: process.argv.slice(1), body: require("node:fs").readFileSync(0, "utf8") }));' -- "$@"; }`,
    toCurl(payload),
  ].join("\n");
  const output = execFileSync(shell, [], {
    input: script,
    env: { PATH: process.env.PATH, NODE_ENV: "test", ...env },
    encoding: "utf8",
    timeout: 5000,
    maxBuffer: 1024 * 1024,
  });
  const captured = JSON.parse(output) as { args: string[]; body: string };
  return { args: captured.args, body: JSON.parse(captured.body) };
}

describe("redactInline", () => {
  it("replaces inline data URIs at any depth and leaves other values alone", () => {
    const redacted = redactInline({ a: [{ url: "data:audio/wav;base64,AAAA" }], b: "https://x.test/a.wav", c: 3 });
    expect(redacted).toEqual({ a: [{ url: "<inline audio/wav data, 26 chars>" }], b: "https://x.test/a.wav", c: 3 });
  });
});

describe("previewPayload and toCurl", () => {
  const payload = { model: "ep-secret-model", content: [{ type: "text", text: "It's alive" }] };

  it("hides the real model ID", () => {
    expect(previewPayload(payload).model).toBe("$SEED_AUDIO_MODEL");
    expect(toCurl(payload)).not.toContain("ep-secret-model");
  });

  it("uses the ModelArk key and default model and endpoint", () => {
    const { args, body } = executeCurl(payload, { ARK_API_KEY: "ark-test-key", SEED_AUDIO_API_KEY: "legacy-test-key" });
    expect(args).toEqual([
      "--location", "https://ark.ap-southeast.bytepluses.com/api/v3/contents/generations",
      "--header", "Content-Type: application/json",
      "--header", "Authorization: Bearer ark-test-key",
      "--data-binary", "@-",
    ]);
    expect(body).toEqual({ ...payload, model: "dola-seed-audio-1-5-261128" });
  });

  it.each([undefined, "", " \t "])("falls back to the legacy key when the ModelArk key is %j", (key) => {
    const { args } = executeCurl(payload, {
      ...(key === undefined ? {} : { ARK_API_KEY: key }),
      SEED_AUDIO_API_KEY: " legacy-test-key ",
    });
    expect(args).toContain("Authorization: Bearer legacy-test-key");
  });

  it("preserves explicit model and endpoint overrides", () => {
    const { args, body } = executeCurl(payload, {
      ARK_API_KEY: " ark-test-key ",
      SEED_AUDIO_MODEL: " ep-override ",
      SEED_AUDIO_ENDPOINT: "https://example.test/generate?one=1&two=2",
    });
    expect(args).toContain("Authorization: Bearer ark-test-key");
    expect(args).toContain("https://example.test/generate?one=1&two=2");
    expect(body.model).toBe("ep-override");
  });

  it.each(["", " \t\n "])("uses the default model when the override is %j", (model) => {
    expect(executeCurl(payload, { SEED_AUDIO_MODEL: model }).body.model).toBe("dola-seed-audio-1-5-261128");
  });

  it.each(["/bin/sh", "/bin/bash"])("preserves apostrophes and shell characters without expansion in %s", (shell) => {
    const text = "It's \"alive\": $HOME ${ARK_API_KEY} $SEED_AUDIO_MODEL $(printf injected >&2) `printf injected >&2` \\\\ C:\\audio\\new\nJSON\n'; printf injected >&2; # & | < >";
    const request = { ...payload, content: [{ type: "text", text }] };
    const { body } = executeCurl(request, { ARK_API_KEY: "test-key", HOME: "must-not-expand" }, shell);
    expect(body.content).toEqual(request.content);
  });

  it("JSON-escapes model overrides and does not evaluate shell characters in environment values", () => {
    const model = "ep-'\"\\$HOME\n$(printf injected)`printf injected`";
    const key = "test-'\"$HOME$(printf injected)`printf injected`";
    const { args, body } = executeCurl(payload, { ARK_API_KEY: key, SEED_AUDIO_MODEL: model });
    expect(args).toContain(`Authorization: Bearer ${key}`);
    expect(body.model).toBe(model);
  });

  it.each(["", "It's $HOME \\\\ ".repeat(5000)])("preserves empty and large prompt text %#", (text) => {
    const request = { ...payload, content: [{ type: "text", text }] };
    expect(executeCurl(request).body.content).toEqual(request.content);
  });

  it("keeps inline media redacted without mutating the input", () => {
    const request = { ...payload, reference: { url: "data:audio/wav;base64,AAAA" } };
    const { body } = executeCurl(request);
    expect(body.reference.url).toBe("<inline audio/wav data, 26 chars>");
    expect(request.reference.url).toBe("data:audio/wav;base64,AAAA");
    expect(request.model).toBe("ep-secret-model");
    expect(toCurl(request)).not.toContain("AAAA");
  });
});
