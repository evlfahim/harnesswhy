import { readFile } from "node:fs/promises";
import { basename, resolve } from "node:path";
import { parseHarnessConfig, type HarnessConfig } from "./schema.js";

export interface ParsedConfig {
  config: HarnessConfig;
  source: string;
  format: "json";
}

export class ConfigParseError extends Error {
  constructor(
    message: string,
    public readonly filePath: string,
    public readonly issues?: unknown,
  ) {
    super(message);
    this.name = "ConfigParseError";
  }
}

/** Strip // line comments and trailing commas for JSONC-ish support. */
export function stripJsonComments(text: string): string {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^"'])\/\/[^\n]*/g, "$1")
    .replace(/,(\s*[}\]])/g, "$1");
}

export function parseConfigString(text: string, source = "<string>"): ParsedConfig {
  let raw: unknown;
  try {
    raw = JSON.parse(stripJsonComments(text));
  } catch (err) {
    throw new ConfigParseError(
      `Invalid JSON in ${source}: ${err instanceof Error ? err.message : String(err)}`,
      source,
    );
  }
  try {
    const config = parseHarnessConfig(raw);
    if (!config.meta) config.meta = {};
    if (!config.meta.source) config.meta.source = source;
    return { config, source, format: "json" };
  } catch (err) {
    throw new ConfigParseError(
      `Invalid harness config in ${source}: ${err instanceof Error ? err.message : String(err)}`,
      source,
      err,
    );
  }
}

export async function parseConfigFile(filePath: string): Promise<ParsedConfig> {
  const abs = resolve(filePath);
  let text: string;
  try {
    text = await readFile(abs, "utf8");
  } catch (err) {
    throw new ConfigParseError(
      `Cannot read config file ${abs}: ${err instanceof Error ? err.message : String(err)}`,
      abs,
    );
  }
  const parsed = parseConfigString(text, abs);
  parsed.config.meta = { ...parsed.config.meta, source: abs, name: parsed.config.meta?.name ?? basename(abs) };
  return parsed;
}

export async function findConfig(startDir = process.cwd()): Promise<string | null> {
  const candidates = ["harness.config.json", ".harnesswhy.json", "harness.json"];
  const { access } = await import("node:fs/promises");
  for (const c of candidates) {
    const p = resolve(startDir, c);
    try {
      await access(p);
      return p;
    } catch { /* try next */ }
  }
  return null;
}
