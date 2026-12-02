import type { HarnessConfig } from "./schema.js";
import { generateWhySheet, type WhySheet } from "./whysheet.js";
import { detectStaleness, type StalenessReport } from "./staleness.js";
import { attributeCosts, type CostAttribution, type SpendRecord } from "./cost.js";
import { proposeRollback, type RollbackProposal, type SnapshotStore } from "./snapshot.js";

export interface FullReport {
  tool: "harnesswhy";
  version: string;
  generatedAt: string;
  config: { name?: string; source?: string };
  why: WhySheet;
  stale: StalenessReport;
  rollback: RollbackProposal | null;
  cost?: CostAttribution;
}

export interface FullReportOptions {
  version: string;
  now?: Date;
  maxAgeDays?: number;
  usedTools?: string[];
  spend?: SpendRecord[];
  store?: SnapshotStore;
  rollbackMaxAgeDays?: number;
}

export function buildFullReport(config: HarnessConfig, opts: FullReportOptions): FullReport {
  const now = opts.now ?? new Date();
  const why = generateWhySheet(config, now);
  const stale = detectStaleness(config, { now, maxAgeDays: opts.maxAgeDays, usedTools: opts.usedTools });
  const rollback = opts.store ? proposeRollback(opts.store, { current: config, maxAgeDays: opts.rollbackMaxAgeDays, now }) : null;
  const report: FullReport = {
    tool: "harnesswhy",
    version: opts.version,
    generatedAt: now.toISOString(),
    config: { name: config.meta?.name, source: config.meta?.source },
    why,
    stale,
    rollback,
  };
  if (opts.spend) report.cost = attributeCosts(config, opts.spend, now);
  return report;
}
