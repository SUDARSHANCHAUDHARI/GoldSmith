import { describe, it, expect } from "vitest";
import { doctor, flowFileFor } from "./doctor.js";
import type { LoadedConfig } from "./config/load.js";
import type { ExecResult } from "./util/exec.js";

const cfg: LoadedConfig = {
  configPath: "/app/goldsmith.config.yaml",
  root: "/app",
  devices: ["android-phone"],
  locales: ["en-US"],
  appearance: "light",
  flowsDir: "/app/.maestro/flows",
  outDir: "/app/out",
  theme: {
    background: "#fff",
    headlineColor: "#000",
    subheadColor: "#333",
    deviceWidthRatio: 0.82,
    copyHeightRatio: 0.22,
  },
  android: { appPath: "/app/app-release.apk", applicationId: "com.example.app" },
  scenes: [{ kind: "screenshot", id: "home", flow: "home" }],
};
const okRun = async (): Promise<ExecResult> => ({ code: 0, stdout: "2.10.0", stderr: "" });

describe("doctor", () => {
  it("computes the flow file path under flowsDir", () => {
    expect(flowFileFor(cfg, "home")).toBe("/app/.maestro/flows/home.yaml");
  });
  it("passes when node, maestro, flows and app are all present", async () => {
    const r = await doctor(cfg, { run: okRun, exists: () => true, nodeVersion: "20.12.0" });
    expect(r.ok).toBe(true);
  });
  it("fails when a referenced flow file is missing", async () => {
    const r = await doctor(cfg, {
      run: okRun,
      exists: (p) => !p.endsWith("home.yaml"),
      nodeVersion: "20.12.0",
    });
    expect(r.ok).toBe(false);
    expect(r.checks.find((c) => c.name.includes("flow"))?.ok).toBe(false);
  });
  it("fails when the node version is below the floor", async () => {
    const r = await doctor(cfg, { run: okRun, exists: () => true, nodeVersion: "18.0.0" });
    expect(r.ok).toBe(false);
  });
  it("fails when maestro is the wrong version", async () => {
    const wrong = async (): Promise<ExecResult> => ({ code: 0, stdout: "2.9.0", stderr: "" });
    const r = await doctor(cfg, { run: wrong, exists: () => true, nodeVersion: "20.12.0" });
    expect(r.checks.find((c) => c.name.toLowerCase().includes("maestro"))?.ok).toBe(false);
  });
});

describe("doctor ffmpeg check", () => {
  it("passes when ffmpeg -version exits 0", async () => {
    const r = await doctor(cfg, { run: okRun, exists: () => true, nodeVersion: "20.12.0" });
    expect(r.checks.find((c) => c.name === "ffmpeg")?.ok).toBe(true);
  });
  it("fails when ffmpeg is absent", async () => {
    const run = async (cmd: string): Promise<ExecResult> =>
      cmd === "ffmpeg"
        ? { code: 127, stdout: "", stderr: "" }
        : { code: 0, stdout: "2.10.0", stderr: "" };
    const r = await doctor(cfg, { run, exists: () => true, nodeVersion: "20.12.0" });
    expect(r.checks.find((c) => c.name === "ffmpeg")?.ok).toBe(false);
  });
});

describe("doctor simctl check (iOS only)", () => {
  const iosCfg: LoadedConfig = {
    ...cfg,
    devices: ["iphone-6.9"],
    ios: { appPath: "/app/App.app", bundleId: "com.example.app" },
  };
  it("adds no simctl check for an android-only config", async () => {
    const r = await doctor(cfg, { run: okRun, exists: () => true, nodeVersion: "20.12.0" });
    expect(r.checks.find((c) => c.name === "simctl")).toBeUndefined();
  });
  it("adds a simctl check when an iOS device is targeted", async () => {
    const r = await doctor(iosCfg, { run: okRun, exists: () => true, nodeVersion: "20.12.0" });
    expect(r.checks.find((c) => c.name === "simctl")?.ok).toBe(true);
  });
});
