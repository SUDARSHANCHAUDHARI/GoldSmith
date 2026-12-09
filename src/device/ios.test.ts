import { describe, it, expect } from "vitest";
import { IosDeviceOps } from "./ios.js";
import type { ExecResult } from "../util/exec.js";

type Call = { cmd: string; args: string[] };
function recorder(map: (c: Call) => ExecResult = () => ({ code: 0, stdout: "", stderr: "" })) {
  const calls: Call[] = [];
  const run = async (cmd: string, args: string[]): Promise<ExecResult> => {
    calls.push({ cmd, args });
    return map({ cmd, args });
  };
  return { calls, run };
}

const listJson = JSON.stringify({
  devices: {
    "com.apple.CoreSimulator.SimRuntime.iOS-26-5": [
      { udid: "SIM-1", name: "iPhone 17 Pro Max", isAvailable: true, state: "Booted" },
    ],
  },
});

describe("IosDeviceOps", () => {
  it("resolves the udid for the device's simulator name", async () => {
    const { run } = recorder((c) =>
      c.args.includes("list")
        ? { code: 0, stdout: listJson, stderr: "" }
        : { code: 0, stdout: "", stderr: "" },
    );
    expect(await new IosDeviceOps(run).resolveUdid("iphone-6.9")).toBe("SIM-1");
  });

  it("throws when no matching simulator exists", async () => {
    const { run } = recorder((c) =>
      c.args.includes("list")
        ? { code: 0, stdout: JSON.stringify({ devices: {} }), stderr: "" }
        : { code: 0, stdout: "", stderr: "" },
    );
    await expect(new IosDeviceOps(run).resolveUdid("iphone-6.9")).rejects.toThrow(/simulator/i);
  });

  it("installs the .app via simctl install", async () => {
    const { calls, run } = recorder();
    await new IosDeviceOps(run).installApp("SIM-1", "/x/App.app", "com.x");
    const inst = calls.find((c) => c.args.includes("install"));
    expect(inst?.cmd).toBe("xcrun");
    expect(inst?.args).toEqual(["simctl", "install", "SIM-1", "/x/App.app"]);
  });

  it("captures a screenshot via simctl io screenshot", async () => {
    const { calls, run } = recorder();
    await new IosDeviceOps(run).screenshot("SIM-1", "/tmp/s.png");
    const shot = calls.find((c) => c.args.includes("screenshot"));
    expect(shot?.args).toEqual(["simctl", "io", "SIM-1", "screenshot", "/tmp/s.png"]);
  });

  it("throws with simctl's stderr when install exits non-zero", async () => {
    const { run } = recorder(() => ({
      code: 1,
      stdout: "",
      stderr: "Failed to install the requested application: bundle not found",
    }));
    await expect(new IosDeviceOps(run).installApp("SIM-1", "/x/App.app", "com.x")).rejects.toThrow(
      /bundle not found/,
    );
  });

  it("throws when the screenshot command exits non-zero", async () => {
    const { run } = recorder(() => ({ code: 1, stdout: "", stderr: "Invalid device: SIM-1" }));
    await expect(new IosDeviceOps(run).screenshot("SIM-1", "/tmp/s.png")).rejects.toThrow(
      /Invalid device/,
    );
  });

  it("pins the status bar via simctl status_bar override", async () => {
    const { calls, run } = recorder();
    await new IosDeviceOps(run).pinStatusBar("iphone-6.9", "SIM-1");
    const sb = calls.find((c) => c.args.includes("override"));
    expect(sb?.args.join(" ")).toContain("--time 9:41");
  });
});
