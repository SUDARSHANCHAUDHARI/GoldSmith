import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { LoadedConfig } from "../config/load.js";
import type { CaptureManifest } from "../capture/capture.js";
import { specFor } from "../specs/stores.js";
import { encodePreview, type PreviewEncodeSpec } from "../engine/ffmpeg.js";
import { runCommand } from "../util/exec.js";

export type EncodeFn = (
  rawPath: string,
  outPath: string,
  width: number,
  spec: PreviewEncodeSpec,
) => Promise<void>;

const defaultEncode: EncodeFn = (rawPath, outPath, width, spec) =>
  encodePreview(runCommand, rawPath, outPath, width, spec);

export async function previewDevice(
  cfg: LoadedConfig,
  deviceKey: string,
  locale: string,
  encode: EncodeFn = defaultEncode,
): Promise<string | null> {
  const rawDir = join(cfg.outDir, "raw", deviceKey);
  const manifest = JSON.parse(
    readFileSync(join(rawDir, "manifest.json"), "utf8"),
  ) as CaptureManifest;
  if (!manifest.preview) return null;

  const store = specFor(deviceKey);
  if (!store.preview) return null;
  const spec: PreviewEncodeSpec = {
    fps: store.preview.fps,
    videoBitrate: store.preview.videoBitrate,
    pixelFormat: store.preview.pixelFormat,
  };

  const outDir = join(cfg.outDir, "previews", deviceKey, locale);
  mkdirSync(outDir, { recursive: true });
  const outPath = join(outDir, "preview.mp4");
  await encode(manifest.preview.clip, outPath, store.screenshot.w, spec);
  return outPath;
}
