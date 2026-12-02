import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseConfigString, parseConfigFile, findConfig, ConfigParseError, stripJsonComments } from "../src/parser.js";

const valid = {
  model: { provider: "openai", name: "gpt-4o" },
  tools: [{ name: "read_file" }],
};

describe("stripJsonComments", () => {
  it("strips line comments and trailing commas", () => {
    const out = stripJsonComments('{ // hi\n "a": 1, }');
    expect(JSON.parse(out)).toEqual({ a: 1 });
  });
});

describe("parseConfigString", () => {
  it("parses valid JSON", () => {
    const r = parseConfigString(JSON.stringify(valid), "test.json");
    expect(r.config.model.name).toBe("gpt-4o");
    expect(r.config.meta?.source).toBe("test.json");
  });

  it("parses JSONC with comments", () => {
    const r = parseConfigString('{ // model\n "model": { "provider": "p", "name": "m" }, }');
    expect(r.config.model.name).toBe("m");
  });

  it("throws ConfigParseError on bad JSON", () => {
    expect(() => parseConfigString("{ not json")).toThrow(ConfigParseError);
  });

  it("throws ConfigParseError on schema violation", () => {
    expect(() => parseConfigString('{"tools": []}')).toThrow(ConfigParseError);
  });
});

describe("parseConfigFile / findConfig", () => {
  let dir: string;
  beforeEach(async () => { dir = await mkdtemp(join(tmpdir(), "hw-")); });
  afterEach(async () => { await rm(dir, { recursive: true, force: true }); });

  it("reads and parses a file", async () => {
    const p = join(dir, "harness.config.json");
    await writeFile(p, JSON.stringify(valid));
    const r = await parseConfigFile(p);
    expect(r.config.model.provider).toBe("openai");
    expect(r.config.meta?.source).toBe(p);
  });

  it("throws on missing file", async () => {
    await expect(parseConfigFile(join(dir, "nope.json"))).rejects.toThrow(ConfigParseError);
  });

  it("findConfig discovers harness.config.json", async () => {
    await writeFile(join(dir, "harness.config.json"), JSON.stringify(valid));
    expect(await findConfig(dir)).toBe(join(dir, "harness.config.json"));
  });

  it("findConfig returns null when absent", async () => {
    expect(await findConfig(dir)).toBeNull();
  });
});
