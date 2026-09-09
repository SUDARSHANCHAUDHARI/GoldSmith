import type { ExecResult } from "../util/exec.js";
import type { RunFn } from "./maestro.js";

export interface PreviewEncodeSpec {
  fps: number;
  videoBitrate: string;
  pixelFormat: string;
}

export interface VideoInfo {
  codecName: string;
  pixFmt: string;
  width: number;
  height: number;
  durationSec: number;
}

export function encodeArgs(
  rawPath: string,
  outPath: string,
  width: number,
  spec: PreviewEncodeSpec,
): string[] {
  return [
    "-y",
    "-i",
    rawPath,
    "-vf",
    `scale=${width}:-2,fps=${spec.fps}`,
    "-c:v",
    "libx264",
    "-pix_fmt",
    spec.pixelFormat,
    "-b:v",
    spec.videoBitrate,
    "-an",
    "-movflags",
    "+faststart",
    outPath,
  ];
}

export function probeArgs(path: string): string[] {
  return [
    "-v",
    "error",
    "-select_streams",
    "v:0",
    "-show_entries",
    "stream=codec_name,pix_fmt,width,height",
    "-show_entries",
    "format=duration",
    "-of",
    "json",
    path,
  ];
}

export function parseProbe(json: string): VideoInfo {
  const data = JSON.parse(json) as {
    streams?: Array<{ codec_name?: string; pix_fmt?: string; width?: number; height?: number }>;
    format?: { duration?: string };
  };
  const s = data.streams?.[0];
  if (!s || s.width == null || s.height == null) {
    throw new Error("ffprobe returned no video stream");
  }
  return {
    codecName: s.codec_name ?? "",
    pixFmt: s.pix_fmt ?? "",
    width: s.width,
    height: s.height,
    durationSec: Number(data.format?.duration ?? 0),
  };
}

export async function encodePreview(
  run: RunFn,
  rawPath: string,
  outPath: string,
  width: number,
  spec: PreviewEncodeSpec,
): Promise<void> {
  const r: ExecResult = await run("ffmpeg", encodeArgs(rawPath, outPath, width, spec));
  if (r.code !== 0) throw new Error(`ffmpeg failed (${r.code}): ${r.stderr.slice(0, 400)}`);
}

export async function probeVideo(run: RunFn, path: string): Promise<VideoInfo> {
  const r = await run("ffprobe", probeArgs(path));
  if (r.code !== 0) throw new Error(`ffprobe failed (${r.code}): ${r.stderr.slice(0, 400)}`);
  return parseProbe(r.stdout);
}
