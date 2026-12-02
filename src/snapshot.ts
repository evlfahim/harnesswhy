import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { join } from "node:path";
import type { HarnessConfig } from "./schema.js";
import { parseHarnessConfig } from "./schema.js";

export interface Snapshot {
  id: string;
  createdAt: string;
  label?: string;
  config: HarnessConfig;
}

export interface SnapshotStoreOptions {
  /** Directory holding the snapshot store. Default: <cwd>/.harnesswhy */
  dir?: string;
}

const STORE_FILE = "snapshots.json";

function newId(now: Date): string {
  return `snap-${now.toISOString().replace(/[:.]/g, "-")}`;
}

export class SnapshotStore {
  readonly dir: string;
  private readonly file: string;

  constructor(options: SnapshotStoreOptions = {}) {
    this.dir = options.dir ?? join(process.cwd(), ".harnesswhy");
    this.file = join(this.dir, STORE_FILE);
  }

  private readAll(): Snapshot[] {
    if (!existsSync(this.file)) return [];
    try {
      const raw = JSON.parse(readFileSync(this.file, "utf8"));
      if (!Array.isArray(raw)) return [];
      return raw
        .filter((s) => s && typeof s === "object" && typeof s.id === "string" && s.config)
        .map((s) => ({ ...s, config: parseHarnessConfig(s.config) }));
    } catch {
      return [];
    }
  }

  private writeAll(snapshots: Snapshot[]): void {
    mkdirSync(this.dir, { recursive: true });
    writeFileSync(this.file, JSON.stringify(snapshots, null, 2) + "\n", "utf8");
  }

  list(): Snapshot[] {
    return this.readAll().sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  get(id: string): Snapshot | undefined {
    return this.readAll().find((s) => s.id === id);
  }

  save(config: HarnessConfig, label?: string, now: Date = new Date()): Snapshot {
    const snapshots = this.readAll();
    const snap: Snapshot = { id: newId(now), createdAt: now.toISOString(), label, config };
    snapshots.push(snap);
    this.writeAll(snapshots);
    return snap;
  }

  delete(id: string): boolean {
    const snapshots = this.readAll();
    const next = snapshots.filter((s) => s.id !== id);
    if (next.length === snapshots.length) return false;
    this.writeAll(next);
    return true;
  }

  latest(): Snapshot | undefined {
    return this.list()[0];
  }
}

export interface RollbackProposal {
  snapshot: Snapshot;
  command: string;
  reason: string;
  /** True when the current config already matches the snapshot. */
  alreadyCurrent: boolean;
}

export interface RollbackOptions {
  /** Current config to compare against. */
  current?: HarnessConfig;
  /** Max age in days for a snapshot to be considered known-good. Default: no limit. */
  maxAgeDays?: number;
  now?: Date;
}

function configsEqual(a: HarnessConfig, b: HarnessConfig): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

export function proposeRollback(store: SnapshotStore, options: RollbackOptions = {}): RollbackProposal | null {
  const now = options.now ?? new Date();
  const snapshots = store.list();
  if (snapshots.length === 0) return null;

  const maxAgeMs = options.maxAgeDays !== undefined ? options.maxAgeDays * 24 * 60 * 60 * 1000 : undefined;
  const candidates = snapshots.filter((s) => {
    if (maxAgeMs !== undefined) {
      const age = now.getTime() - new Date(s.createdAt).getTime();
      if (age > maxAgeMs) return false;
    }
    return true;
  });
  if (candidates.length === 0) return null;

  const chosen = candidates[0];
  const alreadyCurrent = options.current ? configsEqual(options.current, chosen.config) : false;
  return {
    snapshot: chosen,
    command: `harnesswhy rollback --to ${chosen.id}`,
    reason: alreadyCurrent
      ? `Current config matches snapshot ${chosen.id} (${chosen.createdAt}) — no rollback needed.`
      : `Snapshot ${chosen.id} (${chosen.createdAt}) is the most recent known-good config${chosen.label ? ` ("${chosen.label}")` : ""}.`,
    alreadyCurrent,
  };
}

export function renderRollbackMarkdown(proposal: RollbackProposal | null): string {
  if (!proposal) return "# Rollback\n\nNo snapshots available. Save a snapshot with `harnesswhy snapshot` first.\n";
  const lines = ["# Rollback", ""];
  lines.push(`- Snapshot: ${proposal.snapshot.id}`);
  lines.push(`- Created: ${proposal.snapshot.createdAt}`);
  if (proposal.snapshot.label) lines.push(`- Label: ${proposal.snapshot.label}`);
  lines.push(`- Reason: ${proposal.reason}`);
  lines.push("");
  lines.push(`Revert with: \`${proposal.command}\``);
  return lines.join("\n") + "\n";
}
