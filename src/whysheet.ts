import type { HarnessConfig } from "./schema.js";

export type WhyKind = "model" | "tool" | "prompt" | "permission" | "budget";

export interface WhyEvidence {
  source?: string;
  lastChanged?: string;
  note?: string;
}

export interface WhyEntry {
  id: string;
  kind: WhyKind;
  name: string;
  value: string;
  reason: string;
  reasonSource: "config" | "inferred";
  evidence: WhyEvidence;
}

export interface WhySheet {
  configName?: string;
  generatedAt: string;
  entries: WhyEntry[];
  summary: { total: number; withReason: number; missingReason: number };
}

function evidenceFor(config: HarnessConfig, note?: string): WhyEvidence {
  const ev: WhyEvidence = {};
  if (config.meta?.source) ev.source = config.meta.source;
  if (config.meta?.lastChanged) ev.lastChanged = config.meta.lastChanged;
  if (note) ev.note = note;
  return ev;
}

function entry(
  config: HarnessConfig,
  kind: WhyKind,
  name: string,
  value: string,
  reason: string | undefined,
  note?: string,
  inferredReason?: string,
): WhyEntry {
  const hasReason = !!reason && reason.trim().length > 0;
  return {
    id: `${kind}:${name}`,
    kind,
    name,
    value,
    reason: hasReason ? reason!.trim() : (inferredReason ?? `No reason recorded — add a "reason" field to document why this ${kind} exists.`),
    reasonSource: hasReason ? "config" : "inferred",
    evidence: evidenceFor(config, note),
  };
}

export function generateWhySheet(config: HarnessConfig, now: Date = new Date()): WhySheet {
  const entries: WhyEntry[] = [];

  const m = config.model;
  const modelValue = `${m.provider}/${m.name}` + (m.maxTokens ? ` (max ${m.maxTokens} tokens)` : "") + (m.temperature !== undefined ? `, temp ${m.temperature}` : "");
  entries.push(entry(config, "model", m.name, modelValue, undefined, "Model selection drives cost, latency and capability.", `Selected as the default model for this harness (${m.provider}/${m.name}).`));

  for (const t of config.tools) {
    const value = `${t.name}${t.enabled ? " (enabled)" : " (disabled)"}${t.description ? ` — ${t.description}` : ""}`;
    entries.push(entry(config, "tool", t.name, value, t.reason, t.enabled ? undefined : "Tool is currently disabled."));
  }

  for (const p of config.prompts) {
    const value = `[${p.role}] ${p.text.length > 80 ? p.text.slice(0, 77) + "..." : p.text}`;
    const note = p.model ? `Pinned to model ${p.model}.` : undefined;
    entries.push(entry(config, "prompt", p.id, value, p.reason, note));
  }

  for (const p of config.permissions) {
    const value = `${p.action}: ${p.scope}`;
    entries.push(entry(config, "permission", p.scope, value, p.reason));
  }

  for (const b of config.budgets) {
    const value = `${b.limit} ${b.unit} / ${b.period}`;
    entries.push(entry(config, "budget", `${b.period}-${b.unit}`, value, b.reason));
  }

  const withReason = entries.filter((e) => e.reasonSource === "config").length;
  return {
    configName: config.meta?.name,
    generatedAt: now.toISOString(),
    entries,
    summary: { total: entries.length, withReason, missingReason: entries.length - withReason },
  };
}

export function renderWhySheetMarkdown(sheet: WhySheet): string {
  const lines: string[] = [`# Why-sheet${sheet.configName ? `: ${sheet.configName}` : ""}`, "", `Generated ${sheet.generatedAt}`, ""];
  for (const e of sheet.entries) {
    lines.push(`## ${e.kind.toUpperCase()} — ${e.name}`);
    lines.push(`- **Value:** ${e.value}`);
    lines.push(`- **Why:** ${e.reason}`);
    const ev: string[] = [];
    if (e.evidence.source) ev.push(`source: ${e.evidence.source}`);
    if (e.evidence.lastChanged) ev.push(`last changed: ${e.evidence.lastChanged}`);
    if (e.evidence.note) ev.push(e.evidence.note);
    if (ev.length) lines.push(`- **Evidence:** ${ev.join(" · ")}`);
    lines.push("");
  }
  lines.push(`_${sheet.summary.withReason}/${sheet.summary.total} settings have recorded reasons._`);
  return lines.join("\n");
}
