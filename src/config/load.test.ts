import { describe, it, expect } from "vitest";
import { fileURLToPath } from "node:url";
import { loadConfig } from "./load.js";

const fx = (n: string) => fileURLToPath(new URL(`./__fixtures__/${n}`, import.meta.url));

describe("loadConfig", () => {
  it("loads a valid config and resolves paths against the file", () => {
    const c = loadConfig(fx("valid.yaml"));
    expect(c.devices).toEqual(["android-phone"]);
    expect(c.root.endsWith("__fixtures__")).toBe(true);
    expect(c.android?.appPath.endsWith("app-release.apk")).toBe(true);
    expect(c.flowsDir.endsWith(".maestro/flows")).toBe(true);
  });
  it("rejects an unknown device key with a readable error", () => {
    expect(() => loadConfig(fx("bad-device.yaml"))).toThrow(/device/i);
  });
  it("rejects a config whose app path resolves to a secret file", () => {
    expect(() => loadConfig(fx("valid.yaml"), { overrideAppPath: "local.properties" })).toThrow(
      /secret/i,
    );
  });
});

describe("theme defaults", () => {
  it("defaults the theme when omitted", () => {
    const c = loadConfig(fx("valid.yaml"));
    expect(c.theme.deviceWidthRatio).toBeGreaterThan(0);
    expect(c.theme.headlineColor).toMatch(/^#/);
  });
});
