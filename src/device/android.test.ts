import { describe, it, expect } from "vitest";
import { AndroidDeviceOps } from "./android.js";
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

describe("AndroidDeviceOps", () => {
  it("installs with adb -s <serial> install -r <apk>", async () => {
    const { calls, run } = recorder();
    await new AndroidDeviceOps(run).installApp("emulator-5554", "/x/app.apk", "com.x");
    const install = calls.find((c) => c.args.includes("install"));
    expect(install?.cmd).toBe("adb");
    expect(install?.args).toEqual(["-s", "emulator-5554", "install", "-r", "/x/app.apk"]);
  });

  it("pins the status bar by broadcasting demo commands to the serial", async () => {
    const { calls, run } = recorder();
    await new AndroidDeviceOps(run).pinStatusBar("android-phone", "emulator-5554");
    const clock = calls.find((c) => c.args.join(" ").includes("0941"));
    expect(clock).toBeTruthy();
    for (const c of calls) expect(c.args.slice(0, 2)).toEqual(["-s", "emulator-5554"]);
  });

  it("captures a screenshot via exec-out screencap", async () => {
    const { calls, run } = recorder();
    await new AndroidDeviceOps(run).screenshot("emulator-5554", "/tmp/gs-x.png");
    const cap = calls.find((c) => c.args.includes("screencap"));
    expect(cap?.args).toEqual(["-s", "emulator-5554", "exec-out", "screencap", "-p"]);
  });

  const twoEmulators = (c: Call): ExecResult => {
    if (c.args[0] === "devices") {
      return { code: 0, stdout: "List of devices attached\nemulator-5554\tdevice\nemulator-5556\tdevice\n", stderr: "" };
    }
    const avd = { "emulator-5554": "Pixel_9_Pro_API_35", "emulator-5556": "Pixel_Tablet_API_35" }[c.args[1]!];
    return { code: 0, stdout: `${avd}\nOK\n`, stderr: "" };
  };

  it("resolves the emulator whose AVD matches the device key", async () => {
    const { run } = recorder(twoEmulators);
    const ops = new AndroidDeviceOps(run);
    expect(await ops.resolveUdid("android-phone")).toBe("emulator-5554");
    expect(await ops.resolveUdid("android-tablet-10")).toBe("emulator-5556");
  });

  it("throws when only a different profile is running", async () => {
    const { run } = recorder((c) =>
      c.args[0] === "devices"
        ? { code: 0, stdout: "List of devices attached\nemulator-5554\tdevice\n", stderr: "" }
        : { code: 0, stdout: "Pixel_9_Pro_API_35\nOK\n", stderr: "" },
    );
    await expect(new AndroidDeviceOps(run).resolveUdid("android-tablet-10")).rejects.toThrow(/pixel_tablet/);
  });

  it("throws when no emulator is running", async () => {
    const { run } = recorder(() => ({ code: 0, stdout: "List of devices attached\n", stderr: "" }));
    await expect(new AndroidDeviceOps(run).resolveUdid("android-phone")).rejects.toThrow(/emulator/i);
  });
});
