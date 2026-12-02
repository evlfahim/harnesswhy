import type { HarnessConfig } from "./schema.js";

export type StalenessKind = "age" | "unused-tool" | "model-prompt-mismatch";

export interface StalenessFlag {
  kind: StalenessKind;
  id: string;
  name: string;
  severity: "warning" | "info";
  message: string;
  detail?: string;
}

export interface StalenessOptions {
  now?: Date;
  /** Max age in days before the config is flagged stale. Default 90. */
  maxAgeDays?: number;
  /** Names of tools observed as used (e.g. from usage records). */
  usedTools?: string[];
}

export interface StalenessReport {
  generatedAt: string;
  stale: boolean;
  flags: StalenessFlag[];
  summary: { total: number; warnings: number; infos: number };
}

const DAY_MS = 24 * 60 * 60 * 1000;

export function detectStaleness(config: HarnessConfig, opts: StalenessOptions = {}): StalenessReport {
  const now = opts.now ?? new Date();
  const maxAgeDays = opts.maxAgeDays ?? 90;
  const flags: StalenessFlag[] = [];

  // Age check on config-level lastChanged
  const lastChanged = config.meta?.lastChanged;
  if (lastChanged) {
    const changed = new Date(lastChanged);
    if (!isNaN(changed.getTime())) {
      const ageDays = Math.floor((now.getTime() - changed.getTime()) / DAY_MS);
      if (ageDays > maxAgeDays) {
        flags.push({
          kind: "age",
          id: "config:lastChanged",
          name: config.meta?.name ?? "harness config",
          severity: "warning",
          message: `Config untouched for ${ageDays} days (threshold ${maxAgeDays}).`,
          detail: `lastChanged: ${lastChanged}`,
        });
      }
    }
  }

  // Unused tools
  if (opts.usedTools) {
    const used = new Set(opts.usedTools);
    for (const t of config.tools) {
      if (t.enabled && !used.has(t.name)) {
        flags.push({
          kind: "unused-tool",
          id: `tool:${t.name}`,
          name: t.name,
          severity: "info",
          message: `Tool "${t.name}" is enabled but has no recorded usage.`,
        });
      }
    }
  }

  // Model/prompt mismatch
  const currentModel = `${config.model.provider}/${config.model.name}`;
  for (const p of config.prompts) {
    if (p.model && p.model !== config.model.name && p.model !== currentModel) {
      flags.push({
        kind: "model-prompt-mismatch",
        id: `prompt:${p.id}`,
        name: p.id,
        severity: "warning",
        message: `Prompt "${p.id}" is pinned to "${p.model}" but the harness model is "${currentModel}".`,
        detail: "Update the pin or the model to match.",
      });
    }
  }

  const warnings = flags.filter((f) => f.severity === "warning").length;
  const infos = flags.filter((f) => f.severity === "info").length;
  return {
    generatedAt: now.toISOString(),
    stale: flags.length > 0,
    flags,
    summary: { total: flags.length, warnings, infos },
  };
}

export function renderStalenessMarkdown(report: StalenessReport): string {
  const lines = ["# Staleness report", "", `Generated ${report.generatedAt}`, ""];
  if (report.flags.length === 0) {
    lines.push("No staleness flags. All settings look fresh.");
    return lines.join("\n");
  }
  for (const f of report.flags) {
    lines.push(`- **[${f.severity.toUpperCase()}] ${f.kind}** — ${f.name}: ${f.message}`);
    if (f.detail) lines.push(`  - ${f.detail}`);
  }
  lines.push("", `${report.summary.warnings} warning(s), ${report.summary.infos} info(s).`);
  return lines.join("\n");
}
