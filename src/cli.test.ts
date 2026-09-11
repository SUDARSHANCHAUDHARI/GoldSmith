import { describe, it, expect } from "vitest";
import { run, USAGE } from "./cli.js";

describe("cli dispatch", () => {
  it("prints usage and returns 0 for help", async () => {
    expect(await run(["help"])).toBe(0);
    expect(USAGE).toMatch(/goldsmith doctor/);
  });
  it("returns 0 for version", async () => {
    expect(await run(["version"])).toBe(0);
  });
  it("returns 1 for an unknown command", async () => {
    expect(await run(["frobnicate"])).toBe(1);
  });
});

describe("cli usage lists phase-2 commands", () => {
  it("lists capture and verify in usage", async () => {
    expect(await run(["help"])).toBe(0);
    expect(USAGE).toMatch(/goldsmith capture/);
    expect(USAGE).toMatch(/goldsmith verify/);
  });
});

describe("cli usage lists framing commands", () => {
  it("lists frame and all in usage", async () => {
    await run(["help"]);
    expect(USAGE).toMatch(/goldsmith frame/);
    expect(USAGE).toMatch(/goldsmith all/);
  });
});

describe("cli usage lists preview", () => {
  it("lists preview in usage", async () => {
    await run(["help"]);
    expect(USAGE).toMatch(/goldsmith preview/);
  });
});
