import { createServer, type Server, type IncomingMessage, type ServerResponse } from "node:http";
import { parseConfigFile, findConfig, ConfigParseError } from "./parser.js";
import { generateWhySheet } from "./whysheet.js";
import { detectStaleness } from "./staleness.js";
import { SnapshotStore, proposeRollback } from "./snapshot.js";
import type { HarnessConfig } from "./schema.js";

export interface WebOptions {
  port?: number;
  host?: string;
  /** Default config file path (used when no ?file= query param). */
  file?: string;
  /** Snapshot store dir. */
  snapshotDir?: string;
}

const HTML = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>HarnessWhy</title>
<style>
  :root { color-scheme: light dark; }
  * { box-sizing: border-box; }
  body { font-family: ui-sans-serif, system-ui, sans-serif; max-width: 980px; margin: 0 auto; padding: 24px; line-height: 1.5; }
  h1 { font-size: 1.6rem; margin-bottom: 4px; }
  h2 { font-size: 1.1rem; margin-top: 2rem; border-bottom: 1px solid #8884; padding-bottom: 4px; }
  .muted { color: #888; font-size: 0.85rem; }
  .entry { border: 1px solid #8883; border-radius: 8px; padding: 12px 14px; margin: 10px 0; }
  .entry .name { font-weight: 600; }
  .entry .value { font-family: ui-monospace, monospace; font-size: 0.85rem; color: #0a7; word-break: break-word; }
  .badge { display: inline-block; font-size: 0.7rem; padding: 2px 8px; border-radius: 999px; margin-left: 6px; vertical-align: middle; }
  .badge.warning { background: #f59e0b33; color: #b45309; border: 1px solid #f59e0b66; }
  .badge.info { background: #3b82f633; color: #1d4ed8; border: 1px solid #3b82f666; }
  .badge.ok { background: #22c55e22; color: #15803d; border: 1px solid #22c55e55; }
  .reason { margin: 6px 0 2px; }
  .evidence { font-size: 0.75rem; color: #888; }
  .flag { border-left: 4px solid #f59e0b; padding: 6px 10px; margin: 6px 0; background: #f59e0b11; border-radius: 4px; }
  .flag.info { border-color: #3b82f6; background: #3b82f611; }
  button { font: inherit; padding: 8px 16px; border-radius: 6px; border: 1px solid #8886; background: #111; color: #eee; cursor: pointer; }
  @media (prefers-color-scheme: light) { button { background: #222; color: #fff; } }
  code { background: #8882; padding: 1px 5px; border-radius: 4px; }
  #error { color: #dc2626; }
</style>
</head>
<body>
<h1>HarnessWhy</h1>
<p class="muted" id="meta">Loading…</p>
<div id="error"></div>
<h2>Why-sheet</h2>
<div id="why"></div>
<h2>Staleness</h2>
<div id="stale"></div>
<h2>Rollback</h2>
<div id="rollback"></div>
<script>
async function getJSON(url) { const r = await fetch(url); if (!r.ok) throw new Error(await r.text()); return r.json(); }
function esc(s) { return String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
function badge(kind, severity) { return '<span class="badge ' + severity + '">' + esc(kind) + '</span>'; }
async function main() {
  try {
    const [why, stale, rb, snaps] = await Promise.all([getJSON('/api/why'), getJSON('/api/stale'), getJSON('/api/rollback'), getJSON('/api/snapshots').catch(() => [])]);
    document.getElementById('meta').textContent = (why.configName || 'harness') + ' · generated ' + why.generatedAt;
    const flagById = new Map(stale.flags.map(f => [f.id, f]));
    const whyEl = document.getElementById('why');
    whyEl.innerHTML = why.entries.map(e => {
      const f = flagById.get(e.id);
      const b = f ? badge(f.kind, f.severity) : '<span class="badge ok">fresh</span>';
      return '<div class="entry"><span class="name">' + esc(e.name) + '</span>' + b +
        '<div class="value">' + esc(e.value) + '</div>' +
        '<div class="reason"><strong>Why:</strong> ' + esc(e.reason) + ' <span class="muted">(' + esc(e.reasonSource) + ')</span></div>' +
        '<div class="evidence">' + esc([e.evidence.source, e.evidence.lastChanged, e.evidence.note].filter(Boolean).join(' · ')) + '</div></div>';
    }).join('');
    const staleEl = document.getElementById('stale');
    staleEl.innerHTML = stale.flags.length === 0
      ? '<p class="muted">No staleness flags. All settings look fresh.</p>'
      : stale.flags.map(f => '<div class="flag ' + (f.severity === 'info' ? 'info' : '') + '"><strong>[' + esc(f.severity.toUpperCase()) + '] ' + esc(f.kind) + '</strong> — ' + esc(f.name) + ': ' + esc(f.message) + (f.detail ? '<div class="muted">' + esc(f.detail) + '</div>' : '') + '</div>').join('');
    const rbEl = document.getElementById('rollback');
    if (!rb) {
      rbEl.innerHTML = '<p class="muted">No snapshots available.</p><div class="entry"><button id="saveBtn">Save current config as snapshot</button> <span id="saveStatus" class="muted"></span></div>';
      document.getElementById('saveBtn').addEventListener('click', async () => {
        const st = document.getElementById('saveStatus');
        st.textContent = 'Saving…';
        try {
          const r = await fetch('/api/snapshot', { method: 'POST' });
          if (!r.ok) throw new Error(await r.text());
          const snap = await r.json();
          st.textContent = 'Saved ' + snap.id + ' — reload to see rollback proposal.';
        } catch (e) { st.textContent = 'Error: ' + e.message; }
      });
    } else {
      rbEl.innerHTML = '<div class="entry"><div class="name">' + esc(rb.snapshot.id) + '</div>' +
        '<div class="evidence">' + esc(rb.snapshot.createdAt) + (rb.snapshot.label ? ' · "' + esc(rb.snapshot.label) + '"' : '') + '</div>' +
        '<div class="reason">' + esc(rb.reason) + '</div>' +
        '<p><code>' + esc(rb.command) + '</code></p><button id="copyBtn">Copy revert command</button> <span id="copied" class="muted"></span></div>' +
        '<div class="entry"><div class="name">Snapshots</div><button id="saveBtn">Save current config as snapshot</button> <span id="saveStatus" class="muted"></span></div>';
      document.getElementById('copyBtn').addEventListener('click', async () => {
        try { await navigator.clipboard.writeText(rb.command); document.getElementById('copied').textContent = 'Copied!'; }
        catch { document.getElementById('copied').textContent = rb.command; }
      });
      document.getElementById('saveBtn').addEventListener('click', async () => {
        const st = document.getElementById('saveStatus');
        st.textContent = 'Saving…';
        try {
          const r = await fetch('/api/snapshot', { method: 'POST' });
          if (!r.ok) throw new Error(await r.text());
          const snap = await r.json();
          st.textContent = 'Saved ' + snap.id;
        } catch (e) { st.textContent = 'Error: ' + e.message; }
      });
      if (snaps.length) {
        rbEl.innerHTML += '<div class="entry"><div class="name">Snapshot history</div>' + snaps.slice(0, 10).map(x => '<div class="evidence">' + esc(x.id) + ' · ' + esc(x.createdAt) + (x.label ? ' · "' + esc(x.label) + '"' : '') + '</div>').join('') + '</div>';
      }
    }
  } catch (err) {
    document.getElementById('error').textContent = 'Error: ' + err.message;
    document.getElementById('meta').textContent = '';
  }
}
main();
</script>
</body>
</html>`;

async function loadConfig(file?: string): Promise<{ config: HarnessConfig; source: string }> {
  const path = file ?? (await findConfig());
  if (!path) throw new ConfigParseError("No harness config found (looked for harness.config.json, .harnesswhy.json, harness.json).", "<none>");
  const parsed = await parseConfigFile(path);
  return { config: parsed.config, source: parsed.source };
}

function sendJson(res: ServerResponse, status: number, body: unknown) {
  const text = JSON.stringify(body, null, 2);
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  res.end(text);
}

export function createWebServer(options: WebOptions = {}): Server {
  return createServer(async (req: IncomingMessage, res: ServerResponse) => {
    try {
      const url = new URL(req.url ?? "/", "http://localhost");
      const file = url.searchParams.get("file") ?? options.file;
      const snapshotDir = url.searchParams.get("dir") ?? options.snapshotDir;

      if (req.method === "GET" && (url.pathname === "/" || url.pathname === "/index.html")) {
        res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
        res.end(HTML);
        return;
      }
      if (req.method === "GET" && url.pathname === "/api/why") {
        const { config } = await loadConfig(file);
        sendJson(res, 200, generateWhySheet(config));
        return;
      }
      if (req.method === "GET" && url.pathname === "/api/stale") {
        const { config } = await loadConfig(file);
        const maxAgeDays = url.searchParams.get("maxAgeDays") ? parseInt(url.searchParams.get("maxAgeDays")!, 10) : undefined;
        const usedTools = url.searchParams.get("usedTools")?.split(",").map((s) => s.trim()).filter(Boolean);
        sendJson(res, 200, detectStaleness(config, { maxAgeDays, usedTools }));
        return;
      }
      if (req.method === "GET" && url.pathname === "/api/rollback") {
        const { config } = await loadConfig(file);
        const store = new SnapshotStore(snapshotDir ? { dir: snapshotDir } : {});
        const maxAgeDays = url.searchParams.get("maxAgeDays") ? parseInt(url.searchParams.get("maxAgeDays")!, 10) : undefined;
        sendJson(res, 200, proposeRollback(store, { current: config, maxAgeDays }));
        return;
      }
      if (req.method === "GET" && url.pathname === "/api/snapshots") {
        const store = new SnapshotStore(snapshotDir ? { dir: snapshotDir } : {});
        sendJson(res, 200, store.list());
        return;
      }
      if (req.method === "POST" && url.pathname === "/api/snapshot") {
        const { config } = await loadConfig(file);
        const store = new SnapshotStore(snapshotDir ? { dir: snapshotDir } : {});
        const label = url.searchParams.get("label") ?? undefined;
        const snap = store.save(config, label);
        sendJson(res, 201, snap);
        return;
      }
      sendJson(res, 404, { error: "Not found" });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      sendJson(res, 400, { error: msg });
    }
  });
}

export async function serve(options: WebOptions = {}): Promise<{ server: Server; port: number }> {
  const server = createWebServer(options);
  const port = options.port ?? 0;
  await new Promise<void>((resolve) => server.listen(port, options.host ?? "127.0.0.1", resolve));
  const addr = server.address();
  const actualPort = typeof addr === "object" && addr ? addr.port : port;
  return { server, port: actualPort };
}
