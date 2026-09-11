import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, rmSync, mkdirSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { previewDevice } from "./preview.js";
import type { LoadedConfig } from "../config/load.js";

let dir: string;
beforeEach(() => (dir = mkdtempSync(join(tmpdir(), "gs-prev-"))));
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
    scenes: [{ kind: "preview", id: "preview", segments: [{ id: "open", flow: "open" }] }],
  };
}

function writeManifest(hasPreview: boolean) {
  const raw = join(dir, "out", "raw", "android-phone");
  mkdirSync(raw, { recursive: true });
  if (hasPreview) writeFileSync(join(raw, "preview.mp4"), "rawclip");
  writeFileSync(
    join(raw, "manifest.json"),
    JSON.stringify({
      device: "android-phone",
      udid: "x",
      capturedAt: "",
      screenshots: [],
      preview: hasPreview ? { sceneId: "preview", clip: join(raw, "preview.mp4") } : null,
    }),
  );
}

describe("previewDevice", () => {
  it("encodes the raw clip to the previews path at the store width", async () => {
    writeManifest(true);
    let seenWidth: number | undefined;
    const encode = async (_r: string, out: string, width: number) => {
      seenWidth = width;
      writeFileSync(out, "encoded");
    };
    const outPath = await previewDevice(cfg(), "android-phone", "en-US", encode);
    expect(outPath && existsSync(outPath)).toBe(true);
    expect(outPath!.endsWith(join("previews", "android-phone", "en-US", "preview.mp4"))).toBe(true);
    expect(seenWidth).toBe(1080);
  });

  it("returns null when the manifest has no preview", async () => {
    writeManifest(false);
    const encode = async () => {};
    expect(await previewDevice(cfg(), "android-phone", "en-US", encode)).toBeNull();
  });
});
