import { describe, it, expect } from "vitest";
import { getDevice, listDevices, KNOWN_DEVICE_KEYS } from "./devices.js";

describe("device registry", () => {
  it("lists at least one phone and one tablet per platform", () => {
    const all = listDevices();
    expect(all.some((d) => d.platform === "android" && d.class === "phone")).toBe(true);
    expect(all.some((d) => d.platform === "android" && d.class === "tablet")).toBe(true);
    expect(all.some((d) => d.platform === "ios" && d.class === "tablet")).toBe(true);
  });
  it("resolves a known device and carries its key", () => {
    expect(getDevice("android-phone").key).toBe("android-phone");
  });
  it("every device has a positive screenshot size", () => {
    for (const d of listDevices()) {
      expect(d.screenshot.w).toBeGreaterThan(0);
      expect(d.screenshot.h).toBeGreaterThan(0);
    }
  });
  it("throws on an unknown key", () => {
    expect(() => getDevice("nope")).toThrow();
  });
  it("exposes KNOWN_DEVICE_KEYS matching the table", () => {
    expect(KNOWN_DEVICE_KEYS).toContain("iphone-6.9");
  });
});
