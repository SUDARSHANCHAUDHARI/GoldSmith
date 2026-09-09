import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { LoadedConfig } from "../config/load.js";
import type { CaptureManifest } from "../capture/capture.js";
import { specFor } from "../specs/stores.js";
import { composeScreenshot, type ComposeText } from "./compose.js";
import type { Theme } from "../config/schema.js";

export type ComposeFn = (
  rawPath: string,
  size: { w: number; h: number },
  theme: Theme,
  text: ComposeText,
) => Promise<Buffer>;

export function pickText(
  loc: Record<string, string> | undefined,
  locale: string,
): string | undefined {
  if (!loc) return undefined;
  return loc[locale] ?? Object.values(loc)[0];
}

export async function frameDevice(
  cfg: LoadedConfig,
  deviceKey: string,
  locale: string,
  compose: ComposeFn = composeScreenshot,
): Promise<string[]> {
  const rawDir = join(cfg.outDir, "raw", deviceKey);
  const manifest = JSON.parse(
    readFileSync(join(rawDir, "manifest.json"), "utf8"),
  ) as CaptureManifest;
  const size = specFor(deviceKey).screenshot;
  const outDir = join(cfg.outDir, "screenshots", deviceKey, locale);
  mkdirSync(outDir, { recursive: true });

  const written: string[] = [];
  for (const shot of manifest.screenshots) {
    const scene = cfg.scenes.find((s) => s.kind === "screenshot" && s.id === shot.sceneId);
    const text: ComposeText = {
      headline: scene && "headline" in scene ? pickText(scene.headline, locale) : undefined,
      subhead: scene && "subhead" in scene ? pickText(scene.subhead, locale) : undefined,
    };
    const buf = await compose(shot.file, { w: size.w, h: size.h }, cfg.theme, text);
    const out = join(outDir, `${shot.sceneId}.png`);
    writeFileSync(out, buf);
    written.push(out);
  }
  return written;
}
