import { describe, it, expect } from "vitest";
import { computeLayout } from "./layout.js";

const opts = { deviceWidthRatio: 0.82, copyHeightRatio: 0.22 };

describe("computeLayout", () => {
  it("keeps the screenshot inside the canvas below the copy band", () => {
    const L = computeLayout({ w: 1080, h: 1920 }, 1080 / 2400, opts);
    expect(L.screen.x).toBeGreaterThanOrEqual(0);
    expect(L.screen.y).toBeGreaterThanOrEqual(1920 * opts.copyHeightRatio - 1);
    expect(L.screen.x + L.screen.w).toBeLessThanOrEqual(1080);
    expect(L.screen.y + L.screen.h).toBeLessThanOrEqual(1920);
  });
  it("preserves the source aspect ratio of the screen", () => {
    const aspect = 1080 / 2400;
    const L = computeLayout({ w: 1080, h: 1920 }, aspect, opts);
    expect(L.screen.w / L.screen.h).toBeCloseTo(aspect, 2);
  });
  it("scales headline font with canvas width", () => {
    const small = computeLayout({ w: 1080, h: 1920 }, 0.45, opts);
    const big = computeLayout({ w: 2160, h: 3840 }, 0.45, opts);
    expect(big.headline.fontSize).toBeGreaterThan(small.headline.fontSize);
  });
});
