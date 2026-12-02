# Changelog

All notable changes to this project are documented here. The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [0.1.0] - 2026-12-02

### Added
- Normalized harness config schema (model, tools, prompts, permissions, budgets) with zod validation.
- Config parser for harness config files (JSON with comments).
- Why-sheet generator: value → reason → evidence mapping per setting.
- Staleness detector: age threshold, unused tools, model/prompt mismatch.
- Cost attribution: joins spend records to settings.
- Snapshot store and rollback proposer with one-command revert (`rollback --to <id>`).
- CLI: `why`, `stale`, `cost`, `rollback`, `snapshot`, `export`, `serve` — with JSON output and CI-friendly exit codes.
- Local web UI (single-page) served by a tiny local server: why-sheet view, staleness badges, rollback button, snapshot history.
- JSON export and full-report builder for CI and integrations.
- Sample harness fixture and end-to-end test over the full pipeline.
