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

describe("cli no longer hard-skips iOS", () => {
  it("has removed the 'iOS lands in Phase 3' skip", async () => {
    const fs = await import("node:fs");
    const src = fs.readFileSync(new URL("./cli.ts", import.meta.url), "utf8");
    expect(src).not.toMatch(/iOS lands in Phase 3/);
  });
});

describe("cli init", () => {
  it("lists init in usage", async () => {
    await run(["help"]);
    expect(USAGE).toMatch(/goldsmith init/);
  });
});

import { STAGES } from "./cli.js";
describe("cli stages", () => {
  it("exposes the pipeline stages", () => {
    expect(STAGES).toContain("all");
    expect(STAGES).toContain("doctor");
  });
});

import { isInvokedDirectly } from "./cli.js";
describe("cli direct-invocation check", () => {
  it("treats a symlink to the module (npm bin shim) as direct invocation", async () => {
    const fs = await import("node:fs");
    const os = await import("node:os");
    const path = await import("node:path");
    const { fileURLToPath } = await import("node:url");
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "goldsmith-bin-"));
    const link = path.join(dir, "goldsmith");
    fs.symlinkSync(fileURLToPath(new URL("./cli.ts", import.meta.url)), link);
    expect(isInvokedDirectly(link, new URL("./cli.ts", import.meta.url).href)).toBe(true);
    fs.rmSync(dir, { recursive: true });
  });
  it("is false when imported from another entry point or argv[1] is missing", () => {
    const self = new URL("./cli.ts", import.meta.url).href;
    expect(isInvokedDirectly(process.argv[1], self)).toBe(false);
    expect(isInvokedDirectly(undefined, self)).toBe(false);
    expect(isInvokedDirectly("/no/such/file", self)).toBe(false);
  });
});

describe("cli portfolio usage", () => {
  it("lists portfolio in usage", async () => {
    await run(["help"]);
    expect(USAGE).toMatch(/goldsmith portfolio/);
  });
});

import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadConfig } from "./config/load.js";
import { runStage } from "./cli.js";
describe("cli verify", () => {
  it("fails when there is nothing to verify", async () => {
    const cfg = loadConfig(fileURLToPath(new URL("./config/__fixtures__/valid.yaml", import.meta.url)));
    const outDir = mkdtempSync(join(tmpdir(), "goldsmith-verify-"));
    expect(await runStage({ ...cfg, outDir }, "verify")).toBe(false);
  });
});
