import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { describe, expect, it, vi } from "vitest";
import { useServiceStatus } from "@/hooks/use-service-status";
import { SettingsPanel } from "./settings-panel";

vi.mock("next/navigation", () => ({ useRouter: () => ({}) }));
vi.mock("next-themes", () => ({ useTheme: () => ({ theme: "dark", setTheme: vi.fn() }) }));
vi.mock("@/hooks/use-service-status", () => ({ useServiceStatus: vi.fn() }));

describe("Settings hydration", () => {
  it.each([
    { isPending: true, isError: false },
    { isPending: false, isError: true },
    { isPending: false, isError: false, data: { configured: true, modelHint: "cached-model", endpointHost: "example.com" } },
  ])("renders the same initial loading state independently of cached service data: %j", (status) => {
    vi.mocked(useServiceStatus).mockReturnValue(status as ReturnType<typeof useServiceStatus>);
    const html = renderToStaticMarkup(createElement(SettingsPanel));
    expect(html).toContain("Loading settings");
    expect(html).not.toContain("cached-model");
    expect(html).not.toContain("Unreachable");
  });
});
