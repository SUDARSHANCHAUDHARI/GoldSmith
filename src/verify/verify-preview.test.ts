import { describe, it, expect } from "vitest";
import { verifyPreview } from "./verify-preview.js";
import type { VideoInfo } from "../engine/ffmpeg.js";

const ok: VideoInfo = {
  codecName: "h264",
  pixFmt: "yuv420p",
  width: 1080,
  height: 2408,
  durationSec: 18,
};

describe("verifyPreview", () => {
  it("passes a well-formed h264/yuv420p clip at the store width", () => {
    expect(verifyPreview("android-phone", ok)).toEqual([]);
  });
  it("flags a wrong codec", () => {
    expect(verifyPreview("android-phone", { ...ok, codecName: "hevc" }).length).toBeGreaterThan(0);
  });
  it("flags a wrong pixel format", () => {
    expect(verifyPreview("android-phone", { ...ok, pixFmt: "yuv444p" }).length).toBeGreaterThan(0);
  });
  it("flags an odd height", () => {
    expect(verifyPreview("android-phone", { ...ok, height: 2407 }).length).toBeGreaterThan(0);
  });
  it("flags a zero-duration clip", () => {
    expect(verifyPreview("android-phone", { ...ok, durationSec: 0 }).length).toBeGreaterThan(0);
  });
});

import { specFor } from "../specs/stores.js";

describe("verifyPreview App Store bounds", () => {
  const iosOk = { codecName: "h264", pixFmt: "yuv420p", width: 1320, height: 2868, durationSec: 20 };
  it("passes a 20s App Store clip within size", () => {
    expect(verifyPreview("iphone-6.9", iosOk, 1_000_000)).toEqual([]);
  });
  it("flags a too-short App Store clip (<15s)", () => {
    expect(verifyPreview("iphone-6.9", { ...iosOk, durationSec: 10 }).length).toBeGreaterThan(0);
  });
  it("flags an oversized App Store clip", () => {
    const max = specFor("iphone-6.9").preview!.maxBytes;
    expect(verifyPreview("iphone-6.9", iosOk, max + 1).length).toBeGreaterThan(0);
  });
  it("does not enforce duration bounds for Play", () => {
    const playOk = { codecName: "h264", pixFmt: "yuv420p", width: 1080, height: 1920, durationSec: 8 };
    expect(verifyPreview("android-phone", playOk)).toEqual([]);
  });
});
