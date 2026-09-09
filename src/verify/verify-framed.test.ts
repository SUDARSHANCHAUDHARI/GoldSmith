import { describe, it, expect } from "vitest";
import { verifyFramed } from "./verify-framed.js";

describe("verifyFramed", () => {
  it("passes framed files at the store size with no alpha", () => {
    const info = () => ({ width: 1080, height: 1920, hasAlpha: false });
    expect(verifyFramed("android-phone", "en-US", ["/o/home.png"], info)).toEqual([]);
  });
  it("flags a wrong size", () => {
    const info = () => ({ width: 1000, height: 1920, hasAlpha: false });
    expect(verifyFramed("android-phone", "en-US", ["/o/home.png"], info).length).toBeGreaterThan(0);
  });
  it("flags an alpha channel (framed assets must be opaque)", () => {
    const info = () => ({ width: 1080, height: 1920, hasAlpha: true });
    const issues = verifyFramed("android-phone", "en-US", ["/o/home.png"], info);
    expect(issues.some((i) => /alpha/i.test(i.problem))).toBe(true);
  });
});
