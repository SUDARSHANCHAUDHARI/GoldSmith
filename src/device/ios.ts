import { spawn } from "node:child_process";
import { must, runCommand, type ExecResult } from "../util/exec.js";
import { getDevice } from "../registry/devices.js";
import { pickSimulatorUdid, statusBarOverrideArgs } from "./ios-parse.js";
import type { DeviceOps } from "./ops.js";

type RunFn = (cmd: string, args: string[]) => Promise<ExecResult>;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export class IosDeviceOps implements DeviceOps {
  constructor(private run: RunFn = runCommand) {}

  private simctl(args: string[]) {
    return this.run("xcrun", ["simctl", ...args]);
  }

  /** simctl whose failure must not be silently carried past. */
  private mustSimctl(args: string[]) {
    return must(`xcrun simctl ${args.join(" ")}`, this.simctl(args));
  }

  async resolveUdid(key: string): Promise<string> {
    const spec = getDevice(key);
    if (!spec.simulatorName) throw new Error(`Device "${key}" has no simulatorName.`);
    const r = await this.simctl(["list", "devices", "available", "--json"]);
    const udid = pickSimulatorUdid(r.stdout, spec.simulatorName);
    if (!udid) {
      throw new Error(
        `No "${spec.simulatorName}" simulator found. Create one in Xcode > Settings > ` +
          `Components, or: xcrun simctl create "${spec.simulatorName}" "${spec.simulatorName}"`,
      );
    }
    return udid;
  }

  async prepare(key: string, udid: string, appearance: "light" | "dark"): Promise<void> {
    await this.simctl(["boot", udid]).catch(() => {}); // already-booted returns non-zero
    await this.run("xcrun", ["simctl", "bootstatus", udid, "-b"]).catch(() => {});
    await this.mustSimctl(["ui", udid, "appearance", appearance]);
    await this.pinStatusBar(key, udid);
  }

  async installApp(udid: string, appPath: string, _bundleId: string): Promise<void> {
    await this.mustSimctl(["install", udid, appPath]);
  }

  async pinStatusBar(_key: string, udid: string): Promise<void> {
    await this.mustSimctl(statusBarOverrideArgs(udid));
  }

  async screenshot(udid: string, outFile: string): Promise<void> {
    await this.mustSimctl(["io", udid, "screenshot", outFile]);
  }

  async recordWhile(udid: string, outFile: string, body: () => Promise<void>): Promise<void> {
    // recordVideo runs until interrupted; write a .mov (ffmpeg transcodes later).
    const mov = outFile.replace(/\.mp4$/, ".mov");
    const rec = spawn("xcrun", ["simctl", "io", udid, "recordVideo", mov]);
    try {
      await body();
    } finally {
      rec.kill("SIGINT");
      await sleep(1500); // let simctl finalize the file
    }
    if (mov !== outFile) await must(`mv ${mov} ${outFile}`, this.run("mv", ["-f", mov, outFile]));
  }
}
