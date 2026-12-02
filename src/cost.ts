import type { HarnessConfig } from "./schema.js";

export interface SpendRecord {
  date: string;
  amount?: number;
  tokens?: number;
  requests?: number;
  tool?: string;
  model?: string;
  promptId?: string;
  note?: string;
}

export interface SettingAttribution {
  id: string;
  name: string;
  amount: number;
  tokens: number;
  requests: number;
  share: number; // 0..1 share of total amount
}

export interface BudgetAttribution {
  id: string;
  period: string;
  unit: string;
  limit: number;
  spent: number;
  remaining: number;
  utilization: number; // spent / limit
  over: boolean;
}

export interface CostAttribution {
  generatedAt: string;
  totals: { amount: number; tokens: number; requests: number; records: number };
  model: SettingAttribution;
  tools: SettingAttribution[];
  prompts: SettingAttribution[];
  budgets: BudgetAttribution[];
}

export function formatUsd(n: number): string {
  return `$${(Math.round(n * 100) / 100).toFixed(2)}`;
}

function emptyAttr(id: string, name: string): SettingAttribution {
  return { id, name, amount: 0, tokens: 0, requests: 0, share: 0 };
}

function add(a: SettingAttribution, r: SpendRecord) {
  a.amount += r.amount ?? 0;
  a.tokens += r.tokens ?? 0;
  a.requests += r.requests ?? 0;
}

function finalize(a: SettingAttribution, totalAmount: number) {
  a.share = totalAmount > 0 ? a.amount / totalAmount : 0;
  return a;
}

export function attributeCosts(config: HarnessConfig, records: SpendRecord[], now: Date = new Date()): CostAttribution {
  const totals = { amount: 0, tokens: 0, requests: 0, records: records.length };
  for (const r of records) {
    totals.amount += r.amount ?? 0;
    totals.tokens += r.tokens ?? 0;
    totals.requests += r.requests ?? 0;
  }

  // Model attribution: records tagged with the harness model, plus untagged records
  const currentModel = `${config.model.provider}/${config.model.name}`;
  const modelAttr = emptyAttr(`model:${config.model.name}`, currentModel);
  for (const r of records) {
    if (!r.model || r.model === currentModel || r.model === config.model.name) add(modelAttr, r);
  }
  finalize(modelAttr, totals.amount);

  // Tool attribution
  const toolAttrs = config.tools.map((t) => emptyAttr(`tool:${t.name}`, t.name));
  const toolByName = new Map(toolAttrs.map((a) => [a.name, a]));
  for (const r of records) {
    if (r.tool && toolByName.has(r.tool)) add(toolByName.get(r.tool)!, r);
  }
  for (const a of toolAttrs) finalize(a, totals.amount);

  // Prompt attribution
  const promptAttrs = config.prompts.map((p) => emptyAttr(`prompt:${p.id}`, p.id));
  const promptById = new Map(promptAttrs.map((a) => [a.name, a]));
  for (const r of records) {
    if (r.promptId && promptById.has(r.promptId)) add(promptById.get(r.promptId)!, r);
  }
  for (const a of promptAttrs) finalize(a, totals.amount);

  // Budget attribution: compare totals per unit against each budget
  const budgets: BudgetAttribution[] = config.budgets.map((b) => {
    const spent = b.unit === "usd" ? totals.amount : b.unit === "tokens" ? totals.tokens : totals.requests;
    const remaining = Math.max(0, b.limit - spent);
    return {
      id: `budget:${b.period}-${b.unit}`,
      period: b.period,
      unit: b.unit,
      limit: b.limit,
      spent,
      remaining,
      utilization: b.limit > 0 ? spent / b.limit : 0,
      over: spent > b.limit,
    };
  });

  return { generatedAt: now.toISOString(), totals, model: modelAttr, tools: toolAttrs, prompts: promptAttrs, budgets };
}

export function renderCostAttributionMarkdown(attr: CostAttribution): string {
  const lines = ["# Cost attribution", "", `Generated ${attr.generatedAt}`, ""];
  lines.push(`Total: ${formatUsd(attr.totals.amount)} · ${attr.totals.tokens} tokens · ${attr.totals.requests} requests (${attr.totals.records} records)`, "");
  lines.push(`## Model — ${attr.model.name}`, `- ${formatUsd(attr.model.amount)} (${(attr.model.share * 100).toFixed(1)}%) · ${attr.model.tokens} tokens · ${attr.model.requests} requests`, "");
  if (attr.tools.length) {
    lines.push("## Tools");
    for (const t of attr.tools) lines.push(`- ${t.name}: ${formatUsd(t.amount)} · ${t.tokens} tokens · ${t.requests} requests`);
    lines.push("");
  }
  if (attr.prompts.length) {
    lines.push("## Prompts");
    for (const p of attr.prompts) lines.push(`- ${p.name}: ${formatUsd(p.amount)} · ${p.tokens} tokens · ${p.requests} requests`);
    lines.push("");
  }
  if (attr.budgets.length) {
    lines.push("## Budgets");
    for (const b of attr.budgets) {
      lines.push(`- ${b.period} ${b.unit}: ${b.unit === "usd" ? formatUsd(b.spent) : b.spent} / ${b.unit === "usd" ? formatUsd(b.limit) : b.limit} (${(b.utilization * 100).toFixed(1)}%)${b.over ? " — OVER LIMIT" : ""}`);
    }
    lines.push("");
  }
  return lines.join("\n");
}
