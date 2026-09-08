import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { writeFileSync, rmSync, mkdtempSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { pngInfo } from "./image.js";

// Valid 1x1 PNGs generated with zlib: RGB (color type 2) and RGBA (type 6).
const RGB_1x1 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNgYGAAAAAEAAH2FzhVAAAAAElFTkSuQmCC";
const RGBA_1x1 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR4nGNgAAIAAAUAAXpeqz8AAAAASUVORK5CYII=";

let dir: string;
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "gs-img-"));
  writeFileSync(join(dir, "rgb.png"), Buffer.from(RGB_1x1, "base64"));
  writeFileSync(join(dir, "rgba.png"), Buffer.from(RGBA_1x1, "base64"));
  writeFileSync(join(dir, "not.png"), Buffer.from("hello", "utf8"));
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe("pngInfo", () => {
  it("reads width/height and no-alpha for an RGB PNG", () => {
    const i = pngInfo(join(dir, "rgb.png"));
    expect(i).toEqual({ width: 1, height: 1, hasAlpha: false });
  });
  it("detects an alpha channel for an RGBA PNG", () => {
    expect(pngInfo(join(dir, "rgba.png")).hasAlpha).toBe(true);
  });
  it("throws on a non-PNG", () => {
    expect(() => pngInfo(join(dir, "not.png"))).toThrow(/not a png/i);
  });
});
