# HarnessWhy

A local-first **why-sheet** for AI harness configs: it reads a harness's model, tools, prompts, permissions and cost settings, explains *why each exists*, flags stale ones, and proposes a rollback — instead of dumping raw values.

![HarnessWhy web UI (desktop)](docs/screenshots/desktop.png)

![HarnessWhy web UI (mobile)](docs/screenshots/mobile.png)

## Why it's better than the alternatives

| Alternative | What it shows | What it misses |
| --- | --- | --- |
| Settings dumps | Raw values | Why each setting exists, and the evidence behind it |
| Cost dashboards | Spend totals | Which setting drives the spend |
| Config linters | Errors / invalid values | Staleness, unused tools, and rollback options |
| HarnessWhy | Value → reason → evidence, staleness flags, cost attribution, rollback | — |

## Features

- **Why-sheet generator** — one-page explanation per setting: value → reason → evidence (config source, last-changed date, linked issue/commit).
- **Staleness detector** — flags settings untouched past a threshold, unused tools, and prompts that no longer match the model.
- **Cost attribution** — maps token/tool spend back to the settings that caused it.
- **Rollback proposer** — suggests the last known-good snapshot and a one-command revert.
- **Local web UI** (single-page) plus a **CLI** for CI, with JSON export.
- **Snapshot history** stored locally (`.harnesswhy/`) so rollback is always possible.

No paid services, no network calls — everything runs locally.

## Install / run

```sh
npm install
npm run build      # compiles TypeScript to dist/
npm test           # runs the vitest suite
npm run lint       # eslint
```

The CLI is exposed as `harnesswhy` (via `dist/cli.js`). During development you can run it with `node dist/cli.js ...` or `npx tsx src/cli.ts ...`.

## Quick start

```sh
# Use the bundled sample harness
node dist/cli.js why --file samples/harness.config.json
node dist/cli.js stale --file samples/harness.config.json --max-age-days 30 --used-tools read_file,run_tests
node dist/cli.js cost --file samples/harness.config.json --spend samples/spend.json
node dist/cli.js export --file samples/harness.config.json --spend samples/spend.json
node dist/cli.js serve --file samples/harness.config.json
```

The sample intentionally demonstrates staleness: it is old (lastChanged 2026-01-15), has an unused legacy tool (`legacy_search`), and a prompt pinned to an old model (`legacy-note`).

## CLI

```
harnesswhy why       [-f <config>] [--json]                 # why-sheet (markdown or JSON)
harnesswhy stale     [-f <config>] [--max-age-days N] [--used-tools a,b] [--json]
harnesswhy cost      [-f <config>] --spend <file> [--json]
harnesswhy rollback  [-f <config>] [--dir <dir>] [--max-age-days N] [--json] [--to <id>]
harnesswhy snapshot  [-f <config>] [--dir <dir>] [--label <label>]
harnesswhy export    [-f <config>] [--spend <file>] [--dir <dir>] [--max-age-days N] [--used-tools a,b]
harnesswhy serve     [-f <config>] [--port N] [--host H] [--dir <dir>]
```

Config discovery: if `--file` is omitted, HarnessWhy looks for `harness.config.json`, `.harnesswhy.json`, then `harness.json` in the current directory.

### Exit codes (CI-friendly)

| Command | 0 | 1 | 2 |
| --- | --- | --- | --- |
| `stale` | nothing stale | — | stale flags found |
| `cost` | within budget | — | over budget |
| `export` | fresh | — | stale flags found |
| `rollback` | proposal made (or already current); with `--to <id>`, config file is rewritten from the snapshot | no snapshots available / unknown `--to` id | — |

## Web UI

```sh
node dist/cli.js serve --port 3000
# open http://127.0.0.1:3000/
```

The single-page app shows the why-sheet (value/reason/evidence per setting), staleness badges and a flags list, a rollback section with a copy-revert-command button, a "save current config as snapshot" button, and the snapshot history list.

Endpoints: `GET /`, `GET /api/why`, `GET /api/stale`, `GET /api/rollback`, `GET /api/snapshots`, `POST /api/snapshot`.

## Config format

A harness config is a JSON file (comments allowed) shaped like:

```json
{
  "version": "1.0.0",
  "model": { "provider": "anthropic", "name": "claude-sonnet-4-5", "maxTokens": 8192, "temperature": 0.2 },
  "tools": [{ "name": "read_file", "description": "...", "enabled": true, "reason": "..." }],
  "prompts": [{ "id": "system", "role": "system", "text": "...", "model": "claude-sonnet-4-5", "reason": "..." }],
  "permissions": [{ "scope": "repo:read", "action": "allow", "reason": "..." }],
  "budgets": [{ "period": "month", "limit": 50, "unit": "usd", "reason": "..." }],
  "meta": { "name": "my-harness", "description": "...", "lastChanged": "2026-09-15" }
}
```

Validated with zod (`src/schema.ts`). See `samples/harness.config.json` for a complete example.

Spend records (for `cost` / `export`) are a JSON array, e.g. `samples/spend.json`:

```json
[{ "timestamp": "2026-11-20T10:00:00Z", "model": "claude-sonnet-4-5", "tool": "read_file", "tokens": 1200, "costUsd": 0.03 }]
```

## Library API

The core is framework-agnostic and exported from the package root:

```ts
import {
  parseConfigFile, findConfig,
  generateWhySheet, renderWhySheetMarkdown,
  detectStaleness, renderStalenessMarkdown,
  attributeCosts, renderCostAttributionMarkdown,
  SnapshotStore, proposeRollback, renderRollbackMarkdown,
  buildFullReport,
} from "harnesswhy";
```

All functions are pure and synchronous except `parseConfigFile`/`findConfig` (async, filesystem). `buildFullReport(config, opts)` returns the complete JSON report (why + stale + rollback + optional cost).

## Wrapping as a VS Code extension

1. Add `harnesswhy` as a dependency of the extension.
2. In the extension host, call the library (`parseConfigFile`, `generateWhySheet`, `detectStaleness`, `proposeRollback`, `buildFullReport`) against the workspace's harness config.
3. Render the why-sheet in a **webview** (`vscode.window.createWebviewPanel`) — the HTML/CSS is a static single-page app, so you can either reuse the `src/web.ts` markup or embed the JSON report and render it in the webview's own HTML.
4. Surface staleness badges and the rollback button as webview UI; wire the rollback button to a command that runs the revert (e.g. rewriting the config file from the snapshot).

## Wrapping for other harnesses / CI

- **CI**: run `harnesswhy stale --file harness.config.json` (exit 2 on stale) or `harnesswhy export --spend spend.json` as a pipeline step.
- **Other harnesses**: any harness that can emit a config in the HarnessWhy JSON shape (or a thin adapter that converts its native format) can use the CLI or the library. The JSON report is the stable integration surface.

## Development

```sh
npm test           # vitest
npm run lint       # eslint
npm run typecheck  # tsc --noEmit
```

Tests create temp files/dirs in the OS temp folder and clean up after themselves.
