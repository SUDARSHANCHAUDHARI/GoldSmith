import { describe, it, expect } from "vitest";
import { pickSimulatorUdid, statusBarOverrideArgs } from "./ios-parse.js";

const list = JSON.stringify({
  devices: {
    "com.apple.CoreSimulator.SimRuntime.iOS-18-3": [
      { udid: "OLD-UDID", name: "iPhone 17 Pro Max", isAvailable: true, state: "Shutdown" },
    ],
    "com.apple.CoreSimulator.SimRuntime.iOS-26-5": [
      { udid: "NEW-UDID", name: "iPhone 17 Pro Max", isAvailable: true, state: "Shutdown" },
      { udid: "IPAD-UDID", name: "iPad Pro 13-inch (M4)", isAvailable: true, state: "Shutdown" },
    ],
  },
});

describe("pickSimulatorUdid", () => {
  it("picks the device on the newest iOS runtime", () => {
    expect(pickSimulatorUdid(list, "iPhone 17 Pro Max")).toBe("NEW-UDID");
  });
  it("matches by exact name", () => {
    expect(pickSimulatorUdid(list, "iPad Pro 13-inch (M4)")).toBe("IPAD-UDID");
  });
  it("returns null when no device matches", () => {
    expect(pickSimulatorUdid(list, "Apple Watch")).toBeNull();
  });
  it("skips unavailable devices", () => {
    const j = JSON.stringify({
      devices: {
        "com.apple.CoreSimulator.SimRuntime.iOS-26-5": [
          { udid: "U", name: "iPhone 17 Pro Max", isAvailable: false },
        ],
      },
    });
    expect(pickSimulatorUdid(j, "iPhone 17 Pro Max")).toBeNull();
  });
});

describe("statusBarOverrideArgs", () => {
  it("pins 9:41 and full indicators for the udid", () => {
    const a = statusBarOverrideArgs("U1").join(" ");
    expect(a.startsWith("status_bar U1 override")).toBe(true);
    expect(a).toContain("--time 9:41");
    expect(a).toContain("--batteryLevel 100");
  });
});
