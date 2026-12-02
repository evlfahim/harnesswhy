import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { SnapshotStore, proposeRollback, renderRollbackMarkdown } from "../src/snapshot.js";
import type { HarnessConfig } from "../src/schema.js";

function cfg(name = "test"): HarnessConfig {
  return {
    model: { provider: "openai", name: "gpt-5" },
    tools: [{ name: "search", enabled: true }],
    prompts: [],
    permissions: [],
    budgets: [],
    meta: { name },
  };
}

let dir: string;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "harnesswhy-snap-")); });
afterEach(() => { rmSync(dir, { recursive: true, force: true }); });

describe("SnapshotStore", () => {
  it("saves and lists snapshots newest-first", () => {
    const store = new SnapshotStore({ dir });
    store.save(cfg("a"), "first", new Date("2026-01-01T00:00:00Z"));
    store.save(cfg("b"), "second", new Date("2026-02-01T00:00:00Z"));
    const list = store.list();
    expect(list).toHaveLength(2);
    expect(list[0].label).toBe("second");
  });

  it("gets, deletes and returns latest", () => {
    const store = new SnapshotStore({ dir });
    const s = store.save(cfg(), "x", new Date("2026-01-01T00:00:00Z"));
    expect(store.get(s.id)?.label).toBe("x");
    expect(store.latest()?.id).toBe(s.id);
    expect(store.delete(s.id)).toBe(true);
    expect(store.list()).toHaveLength(0);
    expect(store.delete(s.id)).toBe(false);
  });
});

describe("proposeRollback", () => {
  it("returns null with no snapshots", () => {
    expect(proposeRollback(new SnapshotStore({ dir }))).toBeNull();
  });

  it("proposes the most recent snapshot", () => {
    const store = new SnapshotStore({ dir });
    store.save(cfg("old"), "old", new Date("2026-01-01T00:00:00Z"));
    const newer = store.save(cfg("new"), "new", new Date("2026-02-01T00:00:00Z"));
    const p = proposeRollback(store, { now: new Date("2026-03-01T00:00:00Z") });
    expect(p?.snapshot.id).toBe(newer.id);
    expect(p?.command).toContain(newer.id);
    expect(p?.alreadyCurrent).toBe(false);
  });

  it("marks alreadyCurrent when current matches", () => {
    const store = new SnapshotStore({ dir });
    const s = store.save(cfg(), "x", new Date("2026-01-01T00:00:00Z"));
    const p = proposeRollback(store, { current: cfg(), now: new Date("2026-02-01T00:00:00Z") });
    expect(p?.alreadyCurrent).toBe(true);
    expect(p?.snapshot.id).toBe(s.id);
  });

  it("filters by maxAgeDays", () => {
    const store = new SnapshotStore({ dir });
    store.save(cfg(), "old", new Date("2025-01-01T00:00:00Z"));
    const p = proposeRollback(store, { maxAgeDays: 30, now: new Date("2026-01-01T00:00:00Z") });
    expect(p).toBeNull();
  });
});

describe("renderRollbackMarkdown", () => {
  it("renders empty state and a proposal", () => {
    expect(renderRollbackMarkdown(null)).toContain("No snapshots");
    const store = new SnapshotStore({ dir });
    store.save(cfg(), "x", new Date("2026-01-01T00:00:00Z"));
    const p = proposeRollback(store, { now: new Date("2026-02-01T00:00:00Z") });
    const md = renderRollbackMarkdown(p);
    expect(md).toContain("# Rollback");
    expect(md).toContain("harnesswhy rollback");
  });
});
