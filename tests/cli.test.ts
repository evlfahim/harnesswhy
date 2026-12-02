import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, writeFileSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runCli } from "../src/cli.js";

const VALID = {
  model: { provider: "openai", name: "gpt-4o" },
  tools: [{ name: "search", enabled: true, reason: "web lookup" }],
  prompts: [{ id: "sys", text: "You are helpful." }],
  permissions: [{ scope: "fs", action: "allow" }],
  budgets: [{ period: "month", limit: 100, unit: "usd" }],
  meta: { name: "test", lastChanged: new Date().toISOString() },
};

let dir: string;
let cfgPath: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "hw-cli-"));
  cfgPath = join(dir, "harness.config.json");
  writeFileSync(cfgPath, JSON.stringify(VALID));
});

afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe("harnesswhy CLI", () => {
  it("why prints markdown why-sheet", async () => {
    const r = await runCli(["why", "-f", cfgPath]);
    expect(r.code).toBe(0);
    expect(r.stdout).toContain("Why-sheet");
    expect(r.stdout).toContain("gpt-4o");
  });

  it("why --json outputs valid JSON", async () => {
    const r = await runCli(["why", "-f", cfgPath, "--json"]);
    expect(r.code).toBe(0);
    const parsed = JSON.parse(r.stdout);
    expect(parsed.entries.length).toBeGreaterThan(0);
  });

  it("stale exits 0 when fresh", async () => {
    const r = await runCli(["stale", "-f", cfgPath]);
    expect(r.code).toBe(0);
  });

  it("stale exits 2 when stale", async () => {
    const stale = { ...VALID, meta: { ...VALID.meta, lastChanged: "2020-01-01T00:00:00Z" } };
    writeFileSync(cfgPath, JSON.stringify(stale));
    const r = await runCli(["stale", "-f", cfgPath]);
    expect(r.code).toBe(2);
    expect(r.stdout).toContain("age");
  });

  it("stale exits 2 on info-level flags only", async () => {
    const r = await runCli(["stale", "-f", cfgPath, "--used-tools", "other"]);
    expect(r.code).toBe(2);
  });

  it("snapshot saves and rollback proposes", async () => {
    const snapDir = join(dir, ".harnesswhy");
    const r1 = await runCli(["snapshot", "-f", cfgPath, "--dir", snapDir, "--label", "v1"]);
    expect(r1.code).toBe(0);
    expect(existsSync(join(snapDir, "snapshots.json"))).toBe(true);
    const r2 = await runCli(["rollback", "-f", cfgPath, "--dir", snapDir]);
    expect(r2.code).toBe(0);
    expect(r2.stdout).toContain("Rollback");
  });

  it("rollback exits 1 with no snapshots", async () => {
    const r = await runCli(["rollback", "-f", cfgPath, "--dir", join(dir, "empty")]);
    expect(r.code).toBe(1);
  });

  it("returns exit 1 when config missing", async () => {
    const r = await runCli(["why", "-f", join(dir, "nope.json")]);
    expect(r.code).toBe(1);
    expect(r.stderr).toContain("Cannot read");
  });
});

describe("harnesswhy cost/export", () => {
  it("cost attributes spend and exits 0 under budget", async () => {
    const spendPath = join(dir, "spend.json");
    writeFileSync(spendPath, JSON.stringify([{ date: "2026-01-01", amount: 10, tokens: 100, tool: "search" }]));
    const r = await runCli(["cost", "-f", cfgPath, "--spend", spendPath]);
    expect(r.code).toBe(0);
    expect(r.stdout).toContain("Cost");
  });

  it("cost exits 2 when over budget", async () => {
    const spendPath = join(dir, "spend.json");
    writeFileSync(spendPath, JSON.stringify([{ date: "2026-01-01", amount: 500 }]));
    const r = await runCli(["cost", "-f", cfgPath, "--spend", spendPath, "--json"]);
    expect(r.code).toBe(2);
    const parsed = JSON.parse(r.stdout);
    expect(parsed.budgets[0].over).toBe(true);
  });

  it("cost reports friendly error for missing spend file", async () => {
    const r = await runCli(["cost", "-f", cfgPath, "--spend", join(dir, "nope.json")]);
    expect(r.code).toBe(1);
    expect(r.stderr).toContain("Cannot read spend file");
    expect(r.stderr).toContain("nope.json");
  });

  it("export reports friendly error for invalid spend JSON", async () => {
    const spendPath = join(dir, "bad.json");
    writeFileSync(spendPath, "not json");
    const r = await runCli(["export", "-f", cfgPath, "--spend", spendPath]);
    expect(r.code).toBe(1);
    expect(r.stderr).toContain("Invalid JSON in spend file");
  });

  it("export emits full JSON report", async () => {
    const r = await runCli(["export", "-f", cfgPath]);
    expect(r.code).toBe(0);
    const parsed = JSON.parse(r.stdout);
    expect(parsed.tool).toBe("harnesswhy");
    expect(parsed.why.entries.length).toBeGreaterThan(0);
    expect(parsed.stale.stale).toBe(false);
    expect(parsed.rollback).toBeNull();
  });

  it("export exits 2 when stale", async () => {
    const stale = { ...VALID, meta: { ...VALID.meta, lastChanged: "2020-01-01T00:00:00Z" } };
    writeFileSync(cfgPath, JSON.stringify(stale));
    const r = await runCli(["export", "-f", cfgPath]);
    expect(r.code).toBe(2);
    const parsed = JSON.parse(r.stdout);
    expect(parsed.stale.stale).toBe(true);
  });
});

describe("serve command", () => {
  it("returns a live server that serves HTTP", async () => {
    const r = await runCli(["serve", "-f", cfgPath, "--port", "0"]);
    expect(r.code).toBe(0);
    expect(r.server).toBeDefined();
    const addr = r.server!.address();
    const port = typeof addr === "object" && addr ? addr.port : 0;
    expect(port).toBeGreaterThan(0);
    const res = await fetch(`http://127.0.0.1:${port}/api/why`);
    expect(res.status).toBe(200);
    await new Promise((r2) => r.server!.close(r2));
  });
});

describe("rollback --to", () => {
  it("reverts the config file to the snapshot", async () => {
    const snapDir = join(dir, ".harnesswhy");
    await runCli(["snapshot", "-f", cfgPath, "--dir", snapDir, "--label", "v1"]);
    // mutate config
    const mutated = { ...VALID, model: { provider: "openai", name: "gpt-4o-mini" } };
    writeFileSync(cfgPath, JSON.stringify(mutated));
    const list = await runCli(["rollback", "-f", cfgPath, "--dir", snapDir, "--json"]);
    const proposal = JSON.parse(list.stdout);
    const r = await runCli(["rollback", "--to", proposal.snapshot.id, "-f", cfgPath, "--dir", snapDir]);
    expect(r.code).toBe(0);
    const { readFileSync } = await import("node:fs");
    const afterCfg = JSON.parse(readFileSync(cfgPath, "utf8"));
    expect(afterCfg.model.name).toBe("gpt-4o");
  });

  it("exits 1 when snapshot id is unknown", async () => {
    const r = await runCli(["rollback", "--to", "snap-nope", "-f", cfgPath, "--dir", join(dir, "empty")]);
    expect(r.code).toBe(1);
    expect(r.stderr).toContain("Snapshot not found");
  });
});
