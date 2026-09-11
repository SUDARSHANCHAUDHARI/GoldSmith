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
