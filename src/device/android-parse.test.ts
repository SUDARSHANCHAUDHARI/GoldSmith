import { describe, it, expect } from "vitest";
import { parseAdbSerials, avdMatches, demoBroadcasts, DEMO_ENABLE_SETTING } from "./android-parse.js";

describe("avdMatches", () => {
  it("matches an exact or Android Studio-suffixed AVD name, case-insensitively", () => {
    expect(avdMatches("pixel_tablet\nOK\n", ["pixel_tablet"])).toBe(true);
    expect(avdMatches("Pixel_9_Pro_API_35\r\nOK\r\n", ["pixel_10_pro", "pixel_9_pro"])).toBe(true);
  });
  it("rejects other profiles, look-alike prefixes and empty output", () => {
    expect(avdMatches("Pixel_9_Pro_API_35\nOK\n", ["pixel_tablet"])).toBe(false);
    expect(avdMatches("Pixel_9_Pro_Fold_API_35\nOK\n", ["pixel_9_pro"])).toBe(false);
    expect(avdMatches("", ["pixel_9_pro"])).toBe(false);
  });
});

describe("parseAdbSerials", () => {
  it("returns only serials in the device state", () => {
    const out = [
      "List of devices attached",
      "emulator-5554\tdevice",
      "emulator-5556\toffline",
      "R58Mxxxx\tunauthorized",
      "",
    ].join("\n");
    expect(parseAdbSerials(out)).toEqual(["emulator-5554"]);
  });
  it("returns empty when nothing is attached", () => {
    expect(parseAdbSerials("List of devices attached\n\n")).toEqual([]);
  });
});

describe("demoBroadcasts", () => {
  it("pins the clock to 0941 and hides notifications and mobile", () => {
    const flat = demoBroadcasts().map((a) => a.join(" "));
    expect(flat.some((s) => s.includes("clock") && s.includes("0941"))).toBe(true);
    expect(flat.some((s) => s.includes("notifications") && s.includes("false"))).toBe(true);
    expect(flat.some((s) => s.includes("mobile") && s.includes("hide"))).toBe(true);
  });
  it("enables demo mode via a settings write", () => {
    expect(DEMO_ENABLE_SETTING).toEqual(["settings", "put", "global", "sysui_demo_allowed", "1"]);
  });
});
