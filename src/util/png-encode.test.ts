import { describe, it, expect } from "vitest";
import { writeFileSync, rmSync, mkdtempSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { pngEncodeRgb } from "./png-encode.js";
import { pngInfo } from "./image.js";

describe("pngEncodeRgb", () => {
  it("round-trips to a no-alpha PNG of the right size", () => {
    const w = 3;
    const h = 2;
    const rgba = Buffer.alloc(w * h * 4, 0);
    for (let i = 0; i < w * h; i++) {
      rgba[i * 4] = 200; // R
      rgba[i * 4 + 1] = 100; // G
      rgba[i * 4 + 2] = 50; // B
      rgba[i * 4 + 3] = 255; // A (dropped)
    }
    const png = pngEncodeRgb(w, h, rgba);
    const dir = mkdtempSync(join(tmpdir(), "gs-enc-"));
    try {
      const f = join(dir, "o.png");
      writeFileSync(f, png);
      expect(pngInfo(f)).toEqual({ width: 3, height: 2, hasAlpha: false });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("throws when the buffer size does not match", () => {
    expect(() => pngEncodeRgb(2, 2, Buffer.alloc(3))).toThrow(/size/i);
  });
});
