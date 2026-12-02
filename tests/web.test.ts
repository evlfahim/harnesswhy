import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Server } from "node:http";
import { createWebServer } from "../src/web.js";

const CONFIG = {
  model: { provider: "openai", name: "gpt-4o" },
  tools: [{ name: "web", enabled: true, reason: "needs web" }],
  prompts: [{ id: "sys", text: "You are helpful.", model: "gpt-4o" }],
  permissions: [{ scope: "fs", action: "allow" }],
  budgets: [{ period: "month", limit: 100, unit: "usd" }],
  meta: { name: "test", lastChanged: new Date().toISOString() },
};

describe("web server", () => {
  let dir: string;
  let server: Server;
  let port: number;

  beforeEach(async () => {
    dir = mkdtempSync(join(tmpdir(), "harnesswhy-web-"));
    writeFileSync(join(dir, "harness.config.json"), JSON.stringify(CONFIG));
    server = createWebServer({ file: join(dir, "harness.config.json"), snapshotDir: join(dir, ".harnesswhy") });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    const addr = server.address();
    port = typeof addr === "object" && addr ? addr.port : 0;
  });

  afterEach(async () => {
    await new Promise((r) => server.close(r));
    rmSync(dir, { recursive: true, force: true });
  });

  it("serves HTML at /", async () => {
    const res = await fetch(`http://127.0.0.1:${port}/`);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/html");
    expect(await res.text()).toContain("HarnessWhy");
  });

  it("serves why-sheet JSON", async () => {
    const res = await fetch(`http://127.0.0.1:${port}/api/why`);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.entries.length).toBeGreaterThan(0);
  });

  it("serves staleness JSON", async () => {
    const res = await fetch(`http://127.0.0.1:${port}/api/stale`);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toHaveProperty("flags");
  });

  it("serves rollback JSON (null when no snapshots)", async () => {
    const res = await fetch(`http://127.0.0.1:${port}/api/rollback`);
    expect(res.status).toBe(200);
    expect(await res.json()).toBeNull();
  });

  it("saves a snapshot via POST and then proposes rollback", async () => {
    const res = await fetch(`http://127.0.0.1:${port}/api/snapshot?label=test`, { method: "POST" });
    expect(res.status).toBe(201);
    const snap = await res.json();
    expect(snap.id).toMatch(/^snap-/);
    const rb = await (await fetch(`http://127.0.0.1:${port}/api/rollback`)).json();
    expect(rb.snapshot.id).toBe(snap.id);
    expect(rb.alreadyCurrent).toBe(true);
  });

  it("lists snapshots", async () => {
    await fetch(`http://127.0.0.1:${port}/api/snapshot?label=x`, { method: "POST" });
    const res = await fetch(`http://127.0.0.1:${port}/api/snapshots`);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.length).toBe(1);
    expect(body[0].label).toBe("x");
  });

  it("404s unknown paths", async () => {
    const res = await fetch(`http://127.0.0.1:${port}/nope`);
    expect(res.status).toBe(404);
  });
});
