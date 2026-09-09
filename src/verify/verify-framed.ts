import { pngInfo, type PngInfo } from "../util/image.js";
import { specFor } from "../specs/stores.js";
import type { VerifyIssue } from "./verify-raw.js";

export function verifyFramed(
  deviceKey: string,
  _locale: string,
  files: string[],
  info: (p: string) => PngInfo = pngInfo,
): VerifyIssue[] {
  const size = specFor(deviceKey).screenshot;
  const issues: VerifyIssue[] = [];
  for (const f of files) {
    const png = info(f);
    if (png.width !== size.w || png.height !== size.h) {
      issues.push({
        file: f,
        problem: `is ${png.width}x${png.height}, expected ${size.w}x${size.h}`,
      });
    }
    if (png.hasAlpha) {
      issues.push({ file: f, problem: "has an alpha channel; the store forbids it" });
    }
  }
  return issues;
}
