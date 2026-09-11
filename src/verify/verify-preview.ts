import type { VideoInfo } from "../engine/ffmpeg.js";
import { specFor } from "../specs/stores.js";
import type { VerifyIssue } from "./verify-raw.js";

export function verifyPreview(
  deviceKey: string,
  info: VideoInfo,
  fileBytes?: number,
): VerifyIssue[] {
  const store = specFor(deviceKey);
  const width = store.screenshot.w;
  const file = "preview.mp4";
  const issues: VerifyIssue[] = [];

  if (info.codecName !== "h264") {
    issues.push({ file, problem: `codec is ${info.codecName}, expected h264` });
  }
  if (store.preview && info.pixFmt !== store.preview.pixelFormat) {
    issues.push({
      file,
      problem: `pixel format is ${info.pixFmt}, expected ${store.preview.pixelFormat}`,
    });
  }
  if (info.width !== width) {
    issues.push({ file, problem: `width is ${info.width}, expected ${width}` });
  }
  if (info.height <= 0 || info.height % 2 !== 0) {
    issues.push({ file, problem: `height ${info.height} must be positive and even` });
  }
  if (info.durationSec <= 0) {
    issues.push({ file, problem: "duration is zero" });
  }

  // App Store enforces hard preview bounds at upload; Play (YouTube link) does not.
  if (store.store === "appstore" && store.preview) {
    const { minSeconds, maxSeconds, maxBytes } = store.preview;
    if (info.durationSec < minSeconds || info.durationSec > maxSeconds) {
      issues.push({
        file,
        problem: `duration ${info.durationSec.toFixed(1)}s is outside ${minSeconds}-${maxSeconds}s`,
      });
    }
    if (fileBytes != null && maxBytes > 0 && fileBytes > maxBytes) {
      issues.push({ file, problem: `file is ${fileBytes} bytes, over the ${maxBytes} limit` });
    }
  }
  return issues;
}
