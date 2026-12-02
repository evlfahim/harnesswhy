# HarnessWhy

> A local-first why-sheet that reads a harness's model, tools, prompts, permissions and cost settings and explains why each exists, flags stale ones, and proposes a rollback.

Task: HarnessWhy: local-first harness why-sheet that maps model, tools, prompts, permissions and costs to the reason each exists, flags stale settings and proposes rollback; better than settings dumps by explaining why #devtools #vscode #web _(idea from Jarvis)_

## Why it is better than what exists
- Settings dumps that show values but not reasons
- Cost dashboards that show spend but not which setting drives it
- Config linters that flag errors but not staleness or rollback options

## Features
- Parse harness config files (model, tool allowlist, system prompts, permission grants, budgets) into a normalized model
- Why-sheet generator: one-page explanation per setting linking value -> reason -> evidence (config source, last-changed date, linked issue/commit)
- Staleness detector: flags settings untouched past a threshold, unused tools, and prompts that no longer match the model
- Cost attribution: maps token/tool spend back to the settings that caused it
- Rollback proposer: suggests the last known-good config snapshot and a one-command revert
- Local web UI (single-page) plus CLI for CI, with JSON export
- Snapshot history stored locally so rollback is always possible

## Stack
TypeScript/Node (core as a library, CLI via commander, web UI as a static single-page app served by a tiny local server); no paid services

## Becoming a plugin
Core logic lives in a framework-agnostic package (parse/analyze/report) with a stable JSON API; wrap as a VS Code extension by calling the library from the extension host and rendering the why-sheet in a webview, or as a CLI/CI step for other harnesses

## Steps
- [x] 1. Scaffold project: npm init, TypeScript, vitest, eslint; commit skeleton
- [x] 2. Define normalized config schema (model, tools, prompts, permissions, budgets) with zod validation
- [x] 3. Implement config parser for harness config files with unit tests
- [x] 4. Implement why-sheet generator: value -> reason -> evidence mapping with tests
- [x] 5. Implement staleness detector (age, unused tools, model/prompt mismatch) with tests
- [x] 6. Implement cost attribution: join spend records to settings with tests
- [x] 7. Implement snapshot store and rollback proposer with tests
- [x] 8. Build CLI: harnesswhy why / stale / rollback commands, tested via CLI runner
- [x] 9. Build local web UI: why-sheet view, staleness badges, rollback button, served by local server
- [x] 10. Add JSON export and CI-friendly exit codes
- [x] 11. Add sample harness fixture and end-to-end test over the full pipeline
- [x] 12. Write README: how to run locally, how to use CLI/web, how to wrap as a VS Code plugin (library + webview) or other harness
- [ ] 13. Fix CLI serve: don't call process.exit immediately after runCli resolves for the serve command (keep the event loop alive) so the HTTP server actually serves
- [ ] 14. Implement the revert command: add `--to <id>` to rollback (or a `revert` command) that rewrites the config from the snapshot, making the printed one-command revert executable
- [ ] 15. Make `stale` exit 2 on any flags (including info-level) per the README table, and format cost totals as rounded currency instead of raw floats
- [ ] 16. Improve error messages for missing config/spend files with friendly context, and add a stale/unused-tool example to the sample fixture so the sample demonstrates staleness
