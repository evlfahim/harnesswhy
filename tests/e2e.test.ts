import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { parseConfigFile } from "../src/parser.js";
import { generateWhySheet } from "../src/whysheet.js";
import { detectStaleness } from "../src/staleness.js";
import { attributeCosts, type SpendRecord } from "../src/cost.js";
import { SnapshotStore, proposeRollback } from "../src/snapshot.js";
import { buildFullReport } from "../src/report.js";
import { VERSION } from "../src/index.js";
import { runCli } from "../src/cli.js";

const SAMPLE = resolve(__dirname, "..", "samples", "harness.config.json");
const SPEND = resolve(__dirname, "..", "samples", "spend.json");

let dir: string;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "hw-e2e-")); });
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe("end-to-end pipeline over sample fixture", () => {
  it("parses the sample config", async () => {
    const { config, source } = await parseConfigFile(SAMPLE);
    expect(config.model.name).toBe("claude-sonnet-4-5");
    expect(config.tools).toHaveLength(4);
    expect(config.prompts).toHaveLength(3);
    expect(config.permissions).toHaveLength(3);
    expect(config.budgets).toHaveLength(1);
    expect(source).toBe(SAMPLE);
  });

  it("generates a why-sheet covering every setting", async () => {
    const { config } = await parseConfigFile(SAMPLE);
    const sheet = generateWhySheet(config);
    expect(sheet.entries.length).toBeGreaterThanOrEqual(10);
    expect(sheet.entries.some((e) => e.id.startsWith("model"))).toBe(true);
    expect(sheet.entries.some((e) => e.id.startsWith("tool:"))).toBe(true);
    expect(sheet.entries.some((e) => e.id.startsWith("prompt:"))).toBe(true);
    expect(sheet.entries.some((e) => e.id.startsWith("permission:"))).toBe(true);
    expect(sheet.entries.some((e) => e.id.startsWith("budget:"))).toBe(true);
  });

  it("detects staleness and flags the old config", async () => {
    const { config } = await parseConfigFile(SAMPLE);
    const report = detectStaleness(config, { maxAgeDays: 30, usedTools: ["read_file", "run_tests"] });
    expect(report.stale).toBe(true);
    expect(report.flags.some((f) => f.kind === "age")).toBe(true);
    expect(report.flags.some((f) => f.kind === "unused-tool" && f.id === "tool:web_search")).toBe(true);
    expect(report.flags.some((f) => f.kind === "unused-tool" && f.id === "tool:legacy_search")).toBe(true);
    expect(report.flags.some((f) => f.kind === "model-prompt-mismatch" && f.id === "prompt:legacy-note")).toBe(true);
  });

  it("attributes sample spend to settings", async () => {
    const { config } = await parseConfigFile(SAMPLE);
    const spend = JSON.parse(readFileSync(SPEND, "utf8")) as SpendRecord[];
    const attr = attributeCosts(config, spend);
    expect(attr.totals.records).toBe(3);
    expect(attr.totals.amount).toBeCloseTo(13.7, 2);
    expect(attr.model.amount).toBeCloseTo(13.7, 2);
    expect(attr.budgets.length).toBe(1);
    expect(attr.budgets[0].over).toBe(false);
  });

  it("saves a snapshot and proposes a rollback", async () => {
    const { config } = await parseConfigFile(SAMPLE);
    const store = new SnapshotStore({ dir: join(dir, ".harnesswhy") });
    store.save(config, "known-good");
    const proposal = proposeRollback(store, { current: config });
    expect(proposal).not.toBeNull();
    expect(proposal!.snapshot.label).toBe("known-good");
  });

  it("builds a full report", async () => {
    const { config } = await parseConfigFile(SAMPLE);
    const spend = JSON.parse(readFileSync(SPEND, "utf8")) as SpendRecord[];
    const store = new SnapshotStore({ dir: join(dir, ".harnesswhy") });
    store.save(config, "known-good");
    const report = buildFullReport(config, {
      version: VERSION,
      maxAgeDays: 30,
      usedTools: ["read_file", "run_tests"],
      spend,
      store,
    });
    expect(report.tool).toBe("harnesswhy");
    expect(report.why.entries.length).toBeGreaterThan(0);
    expect(report.stale.stale).toBe(true);
    expect(report.cost?.totals.records).toBe(3);
    expect(report.rollback?.snapshot.label).toBe("known-good");
  });

  it("runs the CLI end-to-end on the sample", async () => {
    const why = await runCli(["why", "-f", SAMPLE]);
    expect(why.code).toBe(0);
    expect(why.stdout).toContain("claude-sonnet-4-5");

    const stale = await runCli(["stale", "-f", SAMPLE, "--max-age-days", "30", "--used-tools", "read_file,run_tests"]);
    expect(stale.code).toBe(2);

    const exp = await runCli(["export", "-f", SAMPLE, "--max-age-days", "30", "--used-tools", "read_file,run_tests"]);
    expect(exp.code).toBe(2);
    const report = JSON.parse(exp.stdout);
    expect(report.tool).toBe("harnesswhy");
    expect(report.why.entries.length).toBeGreaterThan(0);
  });
});
