import { describe, it, expect } from "vitest";
import { harnessWhy, VERSION } from "../src/index.js";

describe("skeleton", () => {
  it("exports harnessWhy", () => {
    expect(harnessWhy()).toBe("HarnessWhy");
    expect(VERSION).toBe("0.1.0");
  });
});
