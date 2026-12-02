import { z } from "zod";

export const ModelSchema = z.object({
  provider: z.string().min(1),
  name: z.string().min(1),
  maxTokens: z.number().int().positive().optional(),
  temperature: z.number().min(0).max(2).optional(),
});
export type Model = z.infer<typeof ModelSchema>;

export const ToolSchema = z.object({
  name: z.string().min(1),
  description: z.string().optional(),
  enabled: z.boolean().default(true),
  reason: z.string().optional(),
});
export type Tool = z.infer<typeof ToolSchema>;

export const PromptSchema = z.object({
  id: z.string().min(1),
  role: z.enum(["system", "user", "assistant"]).default("system"),
  text: z.string().min(1),
  model: z.string().optional(),
  reason: z.string().optional(),
});
export type Prompt = z.infer<typeof PromptSchema>;

export const PermissionSchema = z.object({
  scope: z.string().min(1),
  action: z.enum(["allow", "deny"]).default("allow"),
  reason: z.string().optional(),
});
export type Permission = z.infer<typeof PermissionSchema>;

export const BudgetSchema = z.object({
  period: z.enum(["day", "week", "month", "run"]).default("month"),
  limit: z.number().positive(),
  unit: z.enum(["usd", "tokens", "requests"]).default("usd"),
  reason: z.string().optional(),
});
export type Budget = z.infer<typeof BudgetSchema>;

export const HarnessConfigSchema = z.object({
  version: z.string().optional(),
  model: ModelSchema,
  tools: z.array(ToolSchema).default([]),
  prompts: z.array(PromptSchema).default([]),
  permissions: z.array(PermissionSchema).default([]),
  budgets: z.array(BudgetSchema).default([]),
  meta: z.object({
    name: z.string().optional(),
    description: z.string().optional(),
    lastChanged: z.string().optional(),
    source: z.string().optional(),
  }).optional(),
});
export type HarnessConfig = z.infer<typeof HarnessConfigSchema>;

export function parseHarnessConfig(input: unknown): HarnessConfig {
  return HarnessConfigSchema.parse(input);
}

export function safeParseHarnessConfig(input: unknown) {
  return HarnessConfigSchema.safeParse(input);
}
