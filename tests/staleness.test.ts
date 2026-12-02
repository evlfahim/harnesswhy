import { describe, it, expect } from "vitest";
import { detectStaleness, renderStalenessMarkdown } from "../src/staleness.js";
import type { HarnessConfig } from "../src/schema.js";

const base: HarnessConfig = {
  model: { provider: "openai", name: "gpt-4o" },
  tools: [
    { name: "search", enabled: true },
    { name: "legacy", enabled: true },
    { name: "off", enabled: false },
  ],
  prompts: [
    { id: "sys", role: "system", text: "You are helpful.", model: "gpt-4o" },
    { id: "old", role: "system", text: "Old prompt.", model: "gpt-3.5" },
  ],
  permissions: [],
  budgets: [],
  meta: { name: "test", lastChanged: "2026-01-01T00:00:00.000Z" },
};

describe("detectStaleness", () => {
  it("flags old configs", () => {
    const r = detectStaleness(base, { now: new Date("2026-06-01"), usedTools: ["search"] });
    expect(r.flags.some((f) => f.kind === "age")).toBe(true);
    expect(r.stale).toBe(true);
  });

  it("flags unused enabled tools", () => {
    const r = detectStaleness(base, { now: new Date("2026-01-02"), usedTools: ["search"] });
    const unused = r.flags.filter((f) => f.kind === "unused-tool");
    expect(unused.map((f) => f.name)).toEqual(["legacy"]);
  });

  it("flags prompt model mismatch", () => {
    const r = detectStaleness(base, { now: new Date("2026-01-02"), usedTools: ["search", "legacy"] });
    const mismatch = r.flags.filter((f) => f.kind === "model-prompt-mismatch");
    expect(mismatch.map((f) => f.name)).toEqual(["old"]);
  });

  it("reports clean when fresh and consistent", () => {
    const fresh: HarnessConfig = { ...base, meta: { lastChanged: "2026-05-30T00:00:00.000Z" }, prompts: [{ id: "sys", role: "system", text: "x", model: "gpt-4o" }] };
    const r = detectStaleness(fresh, { now: new Date("2026-06-01"), usedTools: ["search", "legacy"] });
    expect(r.flags).toHaveLength(0);
    expect(r.stale).toBe(false);
  });

  it("marks stale when only info-level flags exist", () => {
    const fresh = { ...base, prompts: [{ id: "sys", role: "system" as const, text: "x", model: "gpt-4o" }] };
    const r = detectStaleness(fresh, { now: new Date("2026-01-02"), usedTools: ["search"] });
    expect(r.flags.length).toBeGreaterThan(0);
    expect(r.flags.every((f) => f.severity === "info")).toBe(true);
    expect(r.stale).toBe(true);
  });

  it("renders markdown", () => {
    const r = detectStaleness(base, { now: new Date("2026-06-01"), usedTools: ["search"] });
    const md = renderStalenessMarkdown(r);
    expect(md).toContain("Staleness report");
    expect(md).toContain("age");
  });
});
