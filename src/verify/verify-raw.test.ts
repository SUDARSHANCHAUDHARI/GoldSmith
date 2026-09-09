import { describe, it, expect } from "vitest";
import { verifyRaw } from "./verify-raw.js";
import type { CaptureManifest } from "../capture/capture.js";

const manifest: CaptureManifest = {
  device: "android-phone",
  udid: "emulator-5554",
  capturedAt: "",
  screenshots: [{ sceneId: "home", file: "/x/home.png" }],
  preview: null,
};

describe("verifyRaw", () => {
  it("passes a positive android capture", () => {
    const info = () => ({ width: 1080, height: 2400, hasAlpha: false });
    expect(verifyRaw(manifest, info)).toEqual([]);
  });
  it("allows alpha on a raw capture (framing flattens it later)", () => {
    // adb screencap emits RGBA; the no-alpha rule is a framed-asset check.
    const info = () => ({ width: 1080, height: 2400, hasAlpha: true });
    expect(verifyRaw(manifest, info)).toEqual([]);
  });
  it("flags a zero-size capture", () => {
    const info = () => ({ width: 0, height: 0, hasAlpha: false });
    expect(verifyRaw(manifest, info).length).toBeGreaterThan(0);
  });
  it("flags a mismatch against a fixed native size (iOS device)", () => {
    const iosManifest: CaptureManifest = { ...manifest, device: "iphone-6.9" };
    const info = () => ({ width: 1000, height: 2000, hasAlpha: false });
    const issues = verifyRaw(iosManifest, info);
    expect(issues.some((i) => /expected native/.test(i.problem))).toBe(true);
  });
});
