export function redactInline(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redactInline);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([key, inner]) => [key, redactInline(inner)]));
  }
  if (typeof value === "string" && value.startsWith("data:")) return `<inline ${value.slice(5, value.indexOf(";"))} data, ${value.length.toLocaleString("en-US")} chars>`;
  return value;
}

const MODEL_PLACEHOLDER = "$SEED_AUDIO_MODEL";

export function previewPayload<T extends { model: string }>(payload: T): T {
  return { ...(redactInline(payload) as T), model: MODEL_PLACEHOLDER };
}

export function toCurl(payload: { model: string }): string {
  const body = JSON.stringify(previewPayload(payload), null, 2);
  return [
    `node -e 'const payload = JSON.parse(require("node:fs").readFileSync(0, "utf8")); payload.model = process.env.SEED_AUDIO_MODEL?.trim() || "dola-seed-audio-1-5-261128"; process.stdout.write(JSON.stringify(payload));' <<'JSON' | \\`,
    `curl --location "\${SEED_AUDIO_ENDPOINT:-https://ark.ap-southeast.bytepluses.com/api/v3/contents/generations}" \\`,
    `  --header 'Content-Type: application/json' \\`,
    `  --header "Authorization: Bearer $(node -p 'process.env.ARK_API_KEY?.trim() || process.env.SEED_AUDIO_API_KEY?.trim() || ""')" \\`,
    `  --data-binary @-`,
    body,
    `JSON`,
  ].join("\n");
}
