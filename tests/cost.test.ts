import { describe, it, expect } from "vitest";
import { attributeCosts, renderCostAttributionMarkdown } from "../src/cost.js";
import { parseHarnessConfig } from "../src/schema.js";

const config = parseHarnessConfig({
  model: { provider: "openai", name: "gpt-x" },
  tools: [{ name: "search" }, { name: "fetch" }],
  prompts: [{ id: "sys", text: "be helpful" }],
  budgets: [{ period: "month", limit: 100, unit: "usd" }, { period: "month", limit: 10000, unit: "tokens" }],
});

const records = [
  { date: "2026-12-01", amount: 10, tokens: 1000, requests: 5, tool: "search", model: "openai/gpt-x", promptId: "sys" },
  { date: "2026-12-02", amount: 20, tokens: 2000, requests: 10, tool: "search", model: "openai/gpt-x" },
  { date: "2026-12-02", amount: 5, tokens: 500, requests: 2, tool: "fetch", model: "other/model" },
];

describe("attributeCosts", () => {
  it("totals records", () => {
    const a = attributeCosts(config, records);
    expect(a.totals.amount).toBe(35);
    expect(a.totals.tokens).toBe(3500);
    expect(a.totals.requests).toBe(17);
    expect(a.totals.records).toBe(3);
  });

  it("attributes model spend to current model + untagged", () => {
    const a = attributeCosts(config, records);
    expect(a.model.amount).toBe(30); // records 1+2 (record 3 tagged other/model)
    expect(a.model.share).toBeCloseTo(30 / 35);
  });

  it("attributes per-tool spend", () => {
    const a = attributeCosts(config, records);
    const search = a.tools.find((t) => t.name === "search")!;
    const fetch = a.tools.find((t) => t.name === "fetch")!;
    expect(search.amount).toBe(30);
    expect(fetch.amount).toBe(5);
  });

  it("attributes per-prompt spend", () => {
    const a = attributeCosts(config, records);
    const sys = a.prompts.find((p) => p.name === "sys")!;
    expect(sys.amount).toBe(10);
  });

  it("flags budget over-limit", () => {
    const a = attributeCosts(config, records);
    const usd = a.budgets.find((b) => b.unit === "usd")!;
    const tok = a.budgets.find((b) => b.unit === "tokens")!;
    expect(usd.spent).toBe(35);
    expect(usd.over).toBe(false);
    expect(tok.spent).toBe(3500);
    expect(tok.utilization).toBeCloseTo(0.35);
  });

  it("handles empty records", () => {
    const a = attributeCosts(config, []);
    expect(a.totals.amount).toBe(0);
    expect(a.model.share).toBe(0);
  });

  it("formats totals as rounded currency", () => {
    const a = attributeCosts(config, [{ date: "2026-12-01", amount: 13.700000000000001, tokens: 1, requests: 1 }]);
    const md = renderCostAttributionMarkdown(a);
    expect(md).toContain("$13.70");
    expect(md).not.toContain("13.700000000000001");
  });

  it("renders markdown", () => {
    const md = renderCostAttributionMarkdown(attributeCosts(config, records));
    expect(md).toContain("Cost attribution");
    expect(md).toContain("search");
    expect(md).toContain("Budgets");
  });
});
