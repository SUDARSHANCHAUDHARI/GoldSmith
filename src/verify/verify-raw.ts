import type { CaptureManifest } from "../capture/capture.js";
import { pngInfo, type PngInfo } from "../util/image.js";
import { getDevice } from "../registry/devices.js";

export interface VerifyIssue {
  file: string;
  problem: string;
}

// Raw captures are intermediate. `adb screencap` emits RGBA (with alpha); the
// framing stage flattens each capture onto an opaque background, which removes
// the alpha channel. So the store's "no alpha" rule is a FRAMED-asset check
// (verify in the framing phase), not a raw-capture check. Here we only assert
// the capture is non-empty and, where the device has a fixed native size,
// matches it.
export function verifyRaw(
  manifest: CaptureManifest,
  info: (p: string) => PngInfo = pngInfo,
): VerifyIssue[] {
  const issues: VerifyIssue[] = [];
  const device = getDevice(manifest.device);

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
  }
  return issues;
}
