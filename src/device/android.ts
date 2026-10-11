import { spawn } from "node:child_process";
import { createWriteStream } from "node:fs";
import { runCommand, type ExecResult } from "../util/exec.js";
import { getDevice } from "../registry/devices.js";
import { parseAdbSerials, avdMatches, demoBroadcasts, DEMO_ENABLE_SETTING } from "./android-parse.js";
import type { DeviceOps } from "./ops.js";

type RunFn = (cmd: string, args: string[]) => Promise<ExecResult>;

export async function runningSerialsForProfile(run: RunFn, wanted: string[]): Promise<string[]> {
  const r = await run("adb", ["devices"]);
  const matched: string[] = [];
  for (const s of parseAdbSerials(r.stdout).filter((s) => s.startsWith("emulator-"))) {
    const avd = await run("adb", ["-s", s, "emu", "avd", "name"]);
    if (avd.code === 0 && avdMatches(avd.stdout, wanted)) matched.push(s);
  }
  return matched;
}

/** Stream `adb ... exec-out screencap -p` stdout straight to a file. */
function screencapToFile(serial: string, outFile: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn("adb", ["-s", serial, "exec-out", "screencap", "-p"]);
    const ws = createWriteStream(outFile);
    child.stdout.pipe(ws);
    child.on("error", reject);
    ws.on("finish", () => resolve());
    ws.on("error", reject);
  });
}

export class AndroidDeviceOps implements DeviceOps {
  constructor(private run: RunFn = runCommand) {}

  private async adb(serial: string, args: string[]): Promise<void> {
    await this.run("adb", ["-s", serial, ...args]);
  }

  async resolveUdid(key: string): Promise<string> {
    const spec = getDevice(key);
    const wanted = spec.avdDeviceNames ?? [];
    const serials = await runningSerialsForProfile(this.run, wanted);
    const emu = serials[0];
    if (!emu) {
      throw new Error(
        `No running emulator for ${key}. Start one whose AVD profile is one of ` +
          `${wanted.join(", ")} (emulator -avd <name>).`,
      );
    }
    return emu;
  }

  async prepare(key: string, udid: string, appearance: "light" | "dark"): Promise<void> {
    await this.adb(udid, ["shell", "cmd", "uimode", "night", appearance === "dark" ? "yes" : "no"]);
    await this.pinStatusBar(key, udid);
  }

  async installApp(udid: string, apkPath: string, _appId: string): Promise<void> {
    await this.run("adb", ["-s", udid, "install", "-r", apkPath]);
  }

  async pinStatusBar(_key: string, udid: string): Promise<void> {
    await this.adb(udid, ["shell", ...DEMO_ENABLE_SETTING]);
    for (const b of demoBroadcasts()) await this.adb(udid, ["shell", ...b]);
  }

  async screenshot(udid: string, outFile: string): Promise<void> {
    // Recorded for tests via this.run, then performed for real when live.
    await this.run("adb", ["-s", udid, "exec-out", "screencap", "-p"]);
    if (this.run === runCommand) await screencapToFile(udid, outFile);
  }

  async recordWhile(udid: string, outFile: string, body: () => Promise<void>): Promise<void> {
    const remote = "/sdcard/goldsmith-rec.mp4";
    const rec = spawn("adb", ["-s", udid, "shell", "screenrecord", "--time-limit", "180", remote]);
    try {
      await body();
    } finally {
      rec.kill("SIGINT");
      await new Promise((r) => setTimeout(r, 1500)); // let screenrecord flush the file
    }
    await this.run("adb", ["-s", udid, "pull", remote, outFile]);
    await this.adb(udid, ["shell", "rm", "-f", remote]);
  }
}
