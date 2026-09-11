import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, rmSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { capture, type CaptureManifest } from "./capture.js";
import type { DeviceOps } from "../device/ops.js";
import type { LoadedConfig } from "../config/load.js";

class FakeOps implements DeviceOps {
  installed = false;
  prepared = false;
  shots: string[] = [];
  clips: string[] = [];
  async resolveUdid() {
    return "emulator-5554";
  }
  async prepare() {
    this.prepared = true;
  }
  async installApp() {
    this.installed = true;
  }
  async pinStatusBar() {}
  async screenshot(_u: string, outFile: string) {
    writeFileSync(outFile, "png");
    this.shots.push(outFile);
  }
  async recordWhile(_u: string, outFile: string, body: () => Promise<void>) {
    await body();
    writeFileSync(outFile, "mp4");
    this.clips.push(outFile);
  }
}

let dir: string;
beforeEach(() => (dir = mkdtempSync(join(tmpdir(), "gs-cap-"))));
afterEach(() => rmSync(dir, { recursive: true, force: true }));

function cfg(): LoadedConfig {
  return {
    configPath: join(dir, "goldsmith.config.yaml"),
    root: dir,
    devices: ["android-phone"],
    locales: ["en-US"],
    appearance: "light",
    flowsDir: join(dir, "flows"),
    outDir: join(dir, "out"),
    theme: {
      background: "#fff",
      headlineColor: "#000",
      subheadColor: "#333",
      deviceWidthRatio: 0.82,
      copyHeightRatio: 0.22,
    },
    android: { appPath: join(dir, "app.apk"), applicationId: "com.x" },
    scenes: [
      { kind: "screenshot", id: "home", flow: "home" },
      { kind: "preview", id: "preview", segments: [{ id: "open", flow: "open" }] },
    ],
  };
}

describe("capture (android)", () => {
  it("installs, screenshots each scene, records the preview, writes a manifest", async () => {
    const ops = new FakeOps();
    const runFlow = async () => ({ ok: true, output: "" });
    const m: CaptureManifest = await capture(cfg(), "android-phone", ops, runFlow);

    expect(ops.installed).toBe(true);
    expect(ops.prepared).toBe(true);
    expect(m.screenshots).toHaveLength(1);
    expect(existsSync(m.screenshots[0].file)).toBe(true);
    expect(m.preview?.clip && existsSync(m.preview.clip)).toBe(true);
    const onDisk = JSON.parse(
      readFileSync(join(dir, "out", "raw", "android-phone", "manifest.json"), "utf8"),
    );
    expect(onDisk.device).toBe("android-phone");
  });

  it("throws with the failing scene id when a flow fails", async () => {
    const ops = new FakeOps();
    const runFlow = async (f: string) => ({ ok: !f.includes("home"), output: "boom" });
    await expect(capture(cfg(), "android-phone", ops, runFlow)).rejects.toThrow(/home/);
  });

  it("captures an iOS device using the ios app block", async () => {
    const ops = new FakeOps();
    const iosCfg: LoadedConfig = {
      ...cfg(),
      devices: ["iphone-6.9"],
      ios: { appPath: join(dir, "App.app"), bundleId: "com.x" },
    };
    const m = await capture(iosCfg, "iphone-6.9", ops, async () => ({ ok: true, output: "" }));
    expect(ops.installed).toBe(true);
    expect(m.screenshots).toHaveLength(1);
  });

  it("throws when the ios block is missing for an ios device", async () => {
    const noIos: LoadedConfig = { ...cfg(), devices: ["iphone-6.9"], ios: undefined };
    await expect(
      capture(noIos, "iphone-6.9", new FakeOps(), async () => ({ ok: true, output: "" })),
    ).rejects.toThrow(/ios block/i);
  });
});
