import { describe, it, expect } from "vitest";
import { specFor } from "./stores.js";

describe("store specs", () => {
  it("maps android devices to the Play store, no alpha", () => {
    const s = specFor("android-phone");
    expect(s.store).toBe("play");
    expect(s.allowAlpha).toBe(false);
  });
  it("maps ios devices to the App Store with a bounded preview", () => {
    const s = specFor("iphone-6.9");
    expect(s.store).toBe("appstore");
    expect(s.preview?.maxBytes).toBe(524288000);
  });
  it("carries the device's screenshot size", () => {
    expect(specFor("iphone-6.9").screenshot).toEqual({ w: 1320, h: 2868 });
  });
  it("throws on an unknown device", () => {
    expect(() => specFor("nope")).toThrow();
  });
});
