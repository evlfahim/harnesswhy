import { describe, it, expect } from "vitest";
import { generateWhySheet, renderWhySheetMarkdown } from "../src/whysheet.js";
import { parseHarnessConfig } from "../src/schema.js";

const cfg = parseHarnessConfig({
  model: { provider: "openai", name: "gpt-4o", maxTokens: 4096, temperature: 0.2 },
  tools: [
    { name: "web_search", description: "search the web", reason: "Need fresh docs" },
    { name: "shell", enabled: false, reason: "Disabled for safety" },
  ],
  prompts: [{ id: "sys", text: "You are helpful.", model: "gpt-4o", reason: "Baseline persona" }],
  permissions: [{ scope: "fs:read", action: "allow", reason: "Read-only access" }],
  budgets: [{ period: "month", limit: 50, unit: "usd", reason: "Cap monthly spend" }],
  meta: { name: "demo", source: "/tmp/demo.json", lastChanged: "2026-12-01" },
});

describe("generateWhySheet", () => {
  it("creates one entry per setting", () => {
    const sheet = generateWhySheet(cfg, new Date("2026-12-02T00:00:00Z"));
    expect(sheet.entries).toHaveLength(1 + 2 + 1 + 1 + 1);
    expect(sheet.summary.total).toBe(6);
    expect(sheet.summary.withReason).toBe(5);
    expect(sheet.summary.missingReason).toBe(1); // model has no reason field
  });

  it("marks model as inferred with a reason", () => {
    const sheet = generateWhySheet(cfg);
    const model = sheet.entries.find((e) => e.kind === "model")!;
    expect(model.reasonSource).toBe("inferred");
    expect(model.reason).toContain("gpt-4o");
    expect(model.evidence.source).toBe("/tmp/demo.json");
    expect(model.evidence.lastChanged).toBe("2026-12-01");
  });

  it("uses config reasons and evidence notes", () => {
    const sheet = generateWhySheet(cfg);
    const tool = sheet.entries.find((e) => e.id === "tool:web_search")!;
    expect(tool.reason).toBe("Need fresh docs");
    expect(tool.reasonSource).toBe("config");
    const disabled = sheet.entries.find((e) => e.id === "tool:shell")!;
    expect(disabled.evidence.note).toMatch(/disabled/i);
    const prompt = sheet.entries.find((e) => e.id === "prompt:sys")!;
    expect(prompt.evidence.note).toContain("gpt-4o");
  });

  it("renders markdown with all sections", () => {
    const md = renderWhySheetMarkdown(generateWhySheet(cfg));
    expect(md).toContain("# Why-sheet: demo");
    expect(md).toContain("MODEL");
    expect(md).toContain("tool:web_search".split(":")[1]);
    expect(md).toContain("5/6 settings have recorded reasons");
  });
});
