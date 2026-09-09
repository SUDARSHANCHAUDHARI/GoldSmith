import type { CaptureManifest } from "../capture/capture.js";
import { pngInfo, type PngInfo } from "../util/image.js";
import { getDevice } from "../registry/devices.js";
import { specFor } from "../specs/stores.js";

export interface VerifyIssue {
  file: string;
  problem: string;
}

export function verifyRaw(
  manifest: CaptureManifest,
  info: (p: string) => PngInfo = pngInfo,
): VerifyIssue[] {
  const issues: VerifyIssue[] = [];
  const device = getDevice(manifest.device);
  const store = specFor(manifest.device);

  for (const shot of manifest.screenshots) {
    const png = info(shot.file);
    if (png.width <= 0 || png.height <= 0) {
      issues.push({ file: shot.file, problem: `zero-size capture (${png.width}x${png.height})` });
      continue;
    }
    if (device.native && (png.width !== device.native.w || png.height !== device.native.h)) {
      issues.push({
        file: shot.file,
        problem: `is ${png.width}x${png.height}, expected native ${device.native.w}x${device.native.h}`,
      });
    }
    if (png.hasAlpha && !store.allowAlpha) {
      issues.push({ file: shot.file, problem: "has an alpha channel; the store forbids it" });
    }
  }
  return issues;
}
