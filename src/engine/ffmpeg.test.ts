import { describe, it, expect } from "vitest";
import { encodeArgs, probeArgs, parseProbe, encodePreview, probeVideo } from "./ffmpeg.js";
import type { ExecResult } from "../util/exec.js";

const spec = { fps: 30, videoBitrate: "11M", pixelFormat: "yuv420p" };

describe("encodeArgs", () => {
  it("scales to the target width, sets fps/codec/pixfmt/bitrate, drops audio", () => {
    const a = encodeArgs("/raw.mp4", "/out.mp4", 1080, spec).join(" ");
    expect(a).toContain("-i /raw.mp4");
    expect(a).toContain("scale=1080:-2");
    expect(a).toContain("fps=30");
    expect(a).toContain("-c:v libx264");
    expect(a).toContain("-pix_fmt yuv420p");
    expect(a).toContain("-b:v 11M");
    expect(a).toContain("-an");
    expect(a.endsWith("/out.mp4")).toBe(true);
  });
});

describe("probeArgs", () => {
  it("requests json video-stream + duration entries", () => {
    const a = probeArgs("/o.mp4").join(" ");
    expect(a).toContain("-of json");
    expect(a).toContain("stream=codec_name,pix_fmt,width,height");
  });
});

describe("parseProbe", () => {
  it("reads codec, pix_fmt, dimensions and duration from ffprobe json", () => {
    const json = JSON.stringify({
      streams: [{ codec_name: "h264", pix_fmt: "yuv420p", width: 1080, height: 2408 }],
      format: { duration: "18.5" },
    });
    expect(parseProbe(json)).toEqual({
      codecName: "h264",
      pixFmt: "yuv420p",
      width: 1080,
      height: 2408,
      durationSec: 18.5,
    });
  });
  it("throws on json with no video stream", () => {
    expect(() => parseProbe(JSON.stringify({ streams: [], format: {} }))).toThrow(/stream/i);
  });
});

describe("encodePreview / probeVideo", () => {
  it("throws when ffmpeg exits non-zero", async () => {
    const run = async (): Promise<ExecResult> => ({ code: 1, stdout: "", stderr: "boom" });
    await expect(encodePreview(run, "/raw.mp4", "/out.mp4", 1080, spec)).rejects.toThrow(/ffmpeg/i);
  });
  it("returns parsed info from probeVideo", async () => {
    const json = JSON.stringify({
      streams: [{ codec_name: "h264", pix_fmt: "yuv420p", width: 1080, height: 2408 }],
      format: { duration: "20" },
    });
    const run = async (): Promise<ExecResult> => ({ code: 0, stdout: json, stderr: "" });
    expect((await probeVideo(run, "/out.mp4")).width).toBe(1080);
  });
});
