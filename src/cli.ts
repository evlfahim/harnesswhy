#!/usr/bin/env node
import { Command } from "commander";
import { VERSION } from "./index.js";
import { parseConfigFile, findConfig, ConfigParseError } from "./parser.js";
import { generateWhySheet, renderWhySheetMarkdown } from "./whysheet.js";
import { detectStaleness, renderStalenessMarkdown } from "./staleness.js";
import { SnapshotStore, proposeRollback, renderRollbackMarkdown } from "./snapshot.js";
import { attributeCosts, renderCostAttributionMarkdown, type SpendRecord } from "./cost.js";
import { buildFullReport } from "./report.js";
import { readFile, writeFile } from "node:fs/promises";
import type { Server } from "node:http";
import type { HarnessConfig } from "./schema.js";

export interface CliResult {
  code: number;
  stdout: string;
  stderr: string;
  /** Set when the command started a long-lived server (e.g. `serve`). */
  server?: Server;
}

let activeServer: Server | undefined;

async function loadConfig(file?: string): Promise<{ config: HarnessConfig; source: string }> {
  const path = file ?? (await findConfig());
  if (!path) {
    throw new ConfigParseError("No harness config found (looked for harness.config.json, .harnesswhy.json, harness.json).", "<none>");
  }
  const parsed = await parseConfigFile(path);
  return { config: parsed.config, source: parsed.source };
}


async function loadSpendFile(file: string): Promise<SpendRecord[]> {
  let raw: string;
  try {
    raw = await readFile(file, "utf8");
  } catch (err) {
    throw new Error(`Cannot read spend file ${file}: ${err instanceof Error ? err.message : String(err)}`, { cause: err });
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    throw new Error(`Invalid JSON in spend file ${file}: ${err instanceof Error ? err.message : String(err)}`, { cause: err });
  }
  if (!Array.isArray(parsed)) {
    throw new Error(`Spend file ${file} must contain a JSON array of spend records.`);
  }
  return parsed as SpendRecord[];
}

function buildProgram(): Command {
  const program = new Command();
  program.name("harnesswhy").description("Local-first why-sheet for AI harness configs").version(VERSION);

  program
    .command("why")
    .description("Generate the why-sheet for a harness config")
    .option("-f, --file <path>", "Path to harness config file")
    .option("--json", "Output JSON instead of markdown")
    .action(async (opts: { file?: string; json?: boolean }) => {
      const { config } = await loadConfig(opts.file);
      const sheet = generateWhySheet(config);
      if (opts.json) console.log(JSON.stringify(sheet, null, 2));
      else console.log(renderWhySheetMarkdown(sheet));
    });

  program
    .command("stale")
    .description("Flag stale settings")
    .option("-f, --file <path>", "Path to harness config file")
    .option("--max-age-days <n>", "Max age in days before flagging", (v) => parseInt(v, 10))
    .option("--used-tools <names>", "Comma-separated list of tools observed as used")
    .option("--json", "Output JSON instead of markdown")
    .action(async (opts: { file?: string; maxAgeDays?: number; usedTools?: string; json?: boolean }) => {
      const { config } = await loadConfig(opts.file);
      const report = detectStaleness(config, {
        maxAgeDays: opts.maxAgeDays,
        usedTools: opts.usedTools ? opts.usedTools.split(",").map((s) => s.trim()).filter(Boolean) : undefined,
      });
      if (opts.json) console.log(JSON.stringify(report, null, 2));
      else console.log(renderStalenessMarkdown(report));
      process.exitCode = report.stale ? 2 : 0;
    });

  program
    .command("rollback")
    .description("Propose a rollback from snapshot history")
    .option("-f, --file <path>", "Path to harness config file")
    .option("--dir <path>", "Snapshot store directory")
    .option("--max-age-days <n>", "Only consider snapshots younger than N days", (v) => parseInt(v, 10))
    .option("--json", "Output JSON instead of markdown")
    .option("--to <id>", "Revert the config file to the given snapshot id")
    .action(async (opts: { file?: string; dir?: string; maxAgeDays?: number; json?: boolean; to?: string }) => {
      const { config, source } = await loadConfig(opts.file);
      const store = new SnapshotStore(opts.dir ? { dir: opts.dir } : {});
      if (opts.to) {
        const snap = store.get(opts.to);
        if (!snap) {
          console.error(`Snapshot not found: ${opts.to}`);
          process.exitCode = 1;
          return;
        }
        const reverted = { ...snap.config, meta: { ...snap.config.meta, source } };
        await writeFile(source, JSON.stringify(reverted, null, 2) + "\n", "utf8");
        if (opts.json) console.log(JSON.stringify({ reverted: true, snapshot: snap.id, file: source }, null, 2));
        else console.log(`Reverted ${source} to snapshot ${snap.id} (${snap.createdAt}).`);
        process.exitCode = 0;
        return;
      }
      const proposal = proposeRollback(store, { current: config, maxAgeDays: opts.maxAgeDays });
      if (opts.json) console.log(JSON.stringify(proposal, null, 2));
      else console.log(renderRollbackMarkdown(proposal));
      process.exitCode = proposal ? 0 : 1;
    });

  program
    .command("cost")
    .description("Attribute spend to settings")
    .option("-f, --file <path>", "Path to harness config file")
    .requiredOption("--spend <path>", "Path to JSON file with spend records (array)")
    .option("--json", "Output JSON instead of markdown")
    .action(async (opts: { file?: string; spend: string; json?: boolean }) => {
      const { config } = await loadConfig(opts.file);
      const records = await loadSpendFile(opts.spend);
      const attr = attributeCosts(config, records);
      if (opts.json) console.log(JSON.stringify(attr, null, 2));
      else console.log(renderCostAttributionMarkdown(attr));
      const over = attr.budgets.some((b) => b.over);
      process.exitCode = over ? 2 : 0;
    });

  program
    .command("export")
    .description("Export the full report (why + stale + rollback + cost) as JSON")
    .option("-f, --file <path>", "Path to harness config file")
    .option("--spend <path>", "Path to JSON file with spend records (optional)")
    .option("--dir <path>", "Snapshot store directory")
    .option("--max-age-days <n>", "Max age in days before flagging", (v) => parseInt(v, 10))
    .option("--used-tools <names>", "Comma-separated list of tools observed as used")
    .action(async (opts: { file?: string; spend?: string; dir?: string; maxAgeDays?: number; usedTools?: string }) => {
      const { config } = await loadConfig(opts.file);
      let spend: SpendRecord[] | undefined;
      if (opts.spend) {
        spend = await loadSpendFile(opts.spend);
      }
      const store = new SnapshotStore(opts.dir ? { dir: opts.dir } : {});
      const report = buildFullReport(config, {
        version: VERSION,
        maxAgeDays: opts.maxAgeDays,
        usedTools: opts.usedTools ? opts.usedTools.split(",").map((s) => s.trim()).filter(Boolean) : undefined,
        spend,
        store,
      });
      console.log(JSON.stringify(report, null, 2));
      process.exitCode = report.stale.stale ? 2 : 0;
    });

  program
    .command("serve")
    .description("Serve the local web UI")
    .option("-f, --file <path>", "Path to harness config file")
    .option("--port <n>", "Port to listen on", (v) => parseInt(v, 10), 0)
    .option("--host <host>", "Host to bind", "127.0.0.1")
    .option("--dir <path>", "Snapshot store directory")
    .action(async (opts: { file?: string; port?: number; host?: string; dir?: string }) => {
      const { serve } = await import("./web.js");
      const { server, port } = await serve({ port: opts.port, host: opts.host, file: opts.file, snapshotDir: opts.dir });
      activeServer = server;
      console.log(`HarnessWhy web UI running at http://${opts.host}:${port}/`);
    });

  program
    .command("snapshot")
    .description("Save the current config as a snapshot")
    .option("-f, --file <path>", "Path to harness config file")
    .option("--dir <path>", "Snapshot store directory")
    .option("--label <label>", "Label for the snapshot")
    .action(async (opts: { file?: string; dir?: string; label?: string }) => {
      const { config } = await loadConfig(opts.file);
      const store = new SnapshotStore(opts.dir ? { dir: opts.dir } : {});
      const snap = store.save(config, opts.label);
      console.log(`Saved snapshot ${snap.id}${opts.label ? ` ("${opts.label}")` : ""}`);
    });

  return program;
}

export async function runCli(argv: string[]): Promise<CliResult> {
  const stdout: string[] = [];
  const stderr: string[] = [];
  const origLog = console.log;
  const origErr = console.error;
  const origExitCode = process.exitCode;
  activeServer = undefined;
  console.log = (...args: unknown[]) => stdout.push(args.map(String).join(" "));
  console.error = (...args: unknown[]) => stderr.push(args.map(String).join(" "));
  process.exitCode = undefined;
  try {
    const program = buildProgram();
    program.exitOverride();
    await program.parseAsync(["node", "harnesswhy", ...argv]);
    return { code: process.exitCode ?? 0, stdout: stdout.join("\n"), stderr: stderr.join("\n"), server: activeServer };
  } catch (err: unknown) {
    const e = err as { code?: string; exitCode?: number; message?: string };
    if (e && (e.code === "commander.helpDisplayed" || e.code === "commander.version")) {
      return { code: 0, stdout: stdout.join("\n"), stderr: stderr.join("\n"), server: activeServer };
    }
    if (e && (e.code === "commander.unknownOption" || e.code === "commander.unknownCommand" || e.code === "commander.missingArgument")) {
      return { code: 2, stdout: stdout.join("\n"), stderr: stderr.join("\n") || (e.message ?? String(err)), server: activeServer };
    }
    const msg = err instanceof Error ? err.message : String(err);
    return { code: 1, stdout: stdout.join("\n"), stderr: stderr.join("\n") || msg, server: activeServer };
  } finally {
    console.log = origLog;
    console.error = origErr;
    process.exitCode = origExitCode;
  }
}

// Run when executed directly
import { pathToFileURL } from "node:url";
const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  runCli(process.argv.slice(2)).then((r) => {
    if (r.stdout) process.stdout.write(r.stdout + "\n");
    if (r.stderr) process.stderr.write(r.stderr + "\n");
    if (r.server) {
      // Keep the event loop alive so the HTTP server keeps serving.
      const shutdown = () => { r.server!.close(); process.exit(r.code); };
      process.on("SIGINT", shutdown);
      process.on("SIGTERM", shutdown);
      return;
    }
    process.exit(r.code);
  });
}
