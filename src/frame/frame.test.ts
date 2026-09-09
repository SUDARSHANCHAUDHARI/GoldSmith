import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, rmSync, mkdirSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { frameDevice, pickText } from "./frame.js";
import type { LoadedConfig } from "../config/load.js";

let dir: string;
beforeEach(() => (dir = mkdtempSync(join(tmpdir(), "gs-frame-"))));
afterEach(() => rmSync(dir, { recursive: true, force: true }));

function cfg(): LoadedConfig {
  return {
    configPath: join(dir, "c.yaml"),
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
    scenes: [{ kind: "screenshot", id: "home", flow: "home", headline: { "en-US": "Hi" } }],
  };
}

describe("pickText", () => {
  it("prefers the locale then falls back to the first entry", () => {
    expect(pickText({ "en-US": "A", "th-TH": "B" }, "th-TH")).toBe("B");
    expect(pickText({ "en-US": "A" }, "de-DE")).toBe("A");
    expect(pickText(undefined, "en-US")).toBeUndefined();
  });
});

describe("frameDevice", () => {
  it("composes every raw screenshot to the store size path", async () => {
    const raw = join(dir, "out", "raw", "android-phone");
    mkdirSync(raw, { recursive: true });
    writeFileSync(join(raw, "home.png"), "rawpng");
    writeFileSync(
      join(raw, "manifest.json"),
      JSON.stringify({
        device: "android-phone",
        udid: "x",
        capturedAt: "",
        screenshots: [{ sceneId: "home", file: join(raw, "home.png") }],
        preview: null,
      }),
    );

    let seenSize: { w: number; h: number } | undefined;
    const fakeCompose = async (_r: string, size: { w: number; h: number }) => {
      seenSize = size;
      return Buffer.from("framed");
    };
    const out = await frameDevice(cfg(), "android-phone", "en-US", fakeCompose);
    expect(out).toHaveLength(1);
    expect(existsSync(out[0])).toBe(true);
    expect(out[0].endsWith(join("screenshots", "android-phone", "en-US", "home.png"))).toBe(true);
    expect(seenSize).toEqual({ w: 1080, h: 1920 });
  });
});
