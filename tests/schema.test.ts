import { describe, it, expect } from "vitest";
import { parseHarnessConfig, safeParseHarnessConfig } from "../src/schema.js";

const valid = {
  model: { provider: "openai", name: "gpt-4o", maxTokens: 4096, temperature: 0.2 },
  tools: [{ name: "read_file", reason: "needed for repo access" }],
  prompts: [{ id: "sys", text: "You are helpful.", model: "gpt-4o" }],
  permissions: [{ scope: "fs:read", action: "allow" }],
  budgets: [{ period: "month", limit: 50, unit: "usd" }],
};

describe("HarnessConfigSchema", () => {
  it("parses a valid config with defaults", () => {
    const cfg = parseHarnessConfig(valid);
    expect(cfg.model.name).toBe("gpt-4o");
    expect(cfg.tools[0].enabled).toBe(true);
    expect(cfg.prompts[0].role).toBe("system");
    expect(cfg.permissions[0].action).toBe("allow");
    expect(cfg.budgets[0].period).toBe("month");
  });

  it("rejects missing model", () => {
    const r = safeParseHarnessConfig({ tools: [] });
    expect(r.success).toBe(false);
  });

  it("rejects invalid temperature", () => {
    const r = safeParseHarnessConfig({ ...valid, model: { provider: "p", name: "m", temperature: 3 } });
    expect(r.success).toBe(false);
  });

  it("rejects empty tool name", () => {
    const r = safeParseHarnessConfig({ ...valid, tools: [{ name: "" }] });
    expect(r.success).toBe(false);
  });

  it("rejects negative budget limit", () => {
    const r = safeParseHarnessConfig({ ...valid, budgets: [{ period: "month", limit: 0 }] });
    expect(r.success).toBe(false);
  });
});
