import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { composeScreenshot } from "./compose.js";
import { pngInfo } from "../util/image.js";
import { pngEncodeRgb } from "../util/png-encode.js";
import type { Theme } from "../config/schema.js";

const theme: Theme = {
  background: "linear-gradient(160deg,#E8F1FF,#FFFFFF)",
  headlineColor: "#0E1B2A",
  subheadColor: "#5A6A7D",
  deviceWidthRatio: 0.82,
  copyHeightRatio: 0.22,
};

let dir: string;
let raw: string;
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "gs-comp-"));
  raw = join(dir, "raw.png");
  const w = 40;
  const h = 80;
  const rgba = Buffer.alloc(w * h * 4, 255); // opaque white
  writeFileSync(raw, pngEncodeRgb(w, h, rgba));
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe("composeScreenshot", () => {
  it("produces an RGB PNG at the requested size", async () => {
    const buf = await composeScreenshot(raw, { w: 1080, h: 1920 }, theme, {
      headline: "Track your water",
      subhead: "Simple daily reminders",
    });
    const out = join(dir, "framed.png");
    writeFileSync(out, buf);
    const info = pngInfo(out);
    expect(info.width).toBe(1080);
    expect(info.height).toBe(1920);
    expect(info.hasAlpha).toBe(false);
  });
});

describe("frameStyle", () => {
  it("renders screen-only without a bezel, still RGB at size", async () => {
    const buf = await composeScreenshot(raw, { w: 1080, h: 1920 }, { ...theme, frameStyle: "screen-only" }, {
      headline: "No frame",
    });
    const out = join(dir, "screenonly.png");
    writeFileSync(out, buf);
    const info = pngInfo(out);
    expect(info.width).toBe(1080);
    expect(info.hasAlpha).toBe(false);
  });
});
