import { describe, it, expect } from "vitest";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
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

/** Temp AVD dir whose config.ini declares the given hardware profile. */
function avdDir(profile: string): string {
  const dir = mkdtempSync(join(tmpdir(), "gs-avd-"));
  writeFileSync(join(dir, "config.ini"), `AvdId=x\nhw.device.name=${profile}\n`);
  return dir;
}

/** Fake adb: `devices` lists the serials; `emu avd path` returns each serial's AVD dir. */
function adbWith(avds: Record<string, string>) {
  return recorder(({ args }) => {
    if (args[0] === "devices") {
      const lines = Object.keys(avds).map((s) => `${s}\tdevice`);
      return { code: 0, stdout: ["List of devices attached", ...lines, ""].join("\n"), stderr: "" };
    }
    if (args.slice(2).join(" ") === "emu avd path") {
      return { code: 0, stdout: `${avds[args[1]!]}\nOK\n`, stderr: "" };
    }
    return { code: 0, stdout: "", stderr: "" };
  });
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

  it("fails when adb install exits non-zero", async () => {
    const { run } = recorder(() => ({ code: 1, stdout: "", stderr: "INSTALL_FAILED_UPDATE_INCOMPATIBLE" }));
    await expect(
      new AndroidDeviceOps(run).installApp("emulator-5554", "/x/app.apk", "com.x"),
    ).rejects.toThrow(/INSTALL_FAILED_UPDATE_INCOMPATIBLE/);
  });

  it("fails when adb install prints Failure with exit 0", async () => {
    const { run } = recorder(() => ({ code: 0, stdout: "Failure [INSTALL_FAILED_INVALID_APK]", stderr: "" }));
    await expect(
      new AndroidDeviceOps(run).installApp("emulator-5554", "/x/app.apk", "com.x"),
    ).rejects.toThrow(/INSTALL_FAILED_INVALID_APK/);
  });

  it("resolves the running emulator serial", async () => {
    const { run } = adbWith({ "emulator-5554": avdDir("pixel_9_pro") });
    expect(await new AndroidDeviceOps(run).resolveUdid("android-phone")).toBe("emulator-5554");
  });

  it("picks the emulator whose AVD profile matches the device key", async () => {
    const { calls, run } = adbWith({
      "emulator-5554": avdDir("pixel_9_pro"),
      "emulator-5556": avdDir("pixel_tablet"),
    });
    expect(await new AndroidDeviceOps(run).resolveUdid("android-tablet-10")).toBe("emulator-5556");
    for (const c of calls.filter((c) => c.args[0] !== "devices")) expect(c.args[0]).toBe("-s");
  });

  it("throws when only a non-matching emulator is running", async () => {
    const { run } = adbWith({ "emulator-5554": avdDir("pixel_9_pro") });
    await expect(new AndroidDeviceOps(run).resolveUdid("android-tablet-10")).rejects.toThrow(/emulator/i);
  });

  it("throws with adb's stderr when install exits non-zero", async () => {
    const { run } = recorder(() => ({
      code: 1,
      stdout: "",
      stderr: "adb: failed to install /x/app.apk: INSTALL_FAILED_UPDATE_INCOMPATIBLE",
    }));
    await expect(
      new AndroidDeviceOps(run).installApp("emulator-5554", "/x/app.apk", "com.x"),
    ).rejects.toThrow(/INSTALL_FAILED_UPDATE_INCOMPATIBLE/);
  });

  it("throws when the screencap command exits non-zero", async () => {
    const { run } = recorder(() => ({ code: 1, stdout: "", stderr: "device offline" }));
    await expect(
      new AndroidDeviceOps(run).screenshot("emulator-5554", "/tmp/gs-x.png"),
    ).rejects.toThrow(/device offline/);
  });

  it("throws when no emulator is running", async () => {
    const { run } = recorder(() => ({ code: 0, stdout: "List of devices attached\n", stderr: "" }));
    await expect(new AndroidDeviceOps(run).resolveUdid("android-phone")).rejects.toThrow(/emulator/i);
  });
});
