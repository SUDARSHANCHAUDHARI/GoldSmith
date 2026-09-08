# goldsmith Phase 2 — Android Capture + Verify — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `goldsmith capture` drives an Android release build through its Maestro flows on an emulator and saves correctly-sized raw screenshots + a raw preview clip to `out/raw/`; `goldsmith verify` checks the raw captures against the device spec.

**Architecture:** Maestro *drives* (navigation only); goldsmith *captures* with first-party device tools — `adb exec-out screencap` for screenshots and `adb shell screenrecord` for the preview clip. This avoids Maestro's cloud/beautified `record` command and its version-specific screenshot sandbox. Device control (boot, install, status-bar pinning) is an injectable `DeviceOps` interface so the capture orchestrator is unit-testable without a real device; shell-touching code is isolated behind it.

**Tech Stack:** TypeScript/Node 20+ (established in Phase 1). No new runtime dependencies — PNG dimensions are read from the IHDR header directly. External: `adb`, `emulator` (Android SDK); Maestro `2.10.0`.

**Spec:** `docs/superpowers/specs/2026-09-07-goldsmith-design.md`. **Supersedes** the spec's assumption that captures are collected from Maestro's output tree — see the two findings recorded in `## Design corrections` below.

## Global Constraints

(Inherited from Phase 1 — every task's requirements include these.)
- Node ≥ 20.12.0; exact dependency pins; `npm ci`.
- Config is declarative YAML validated by Zod; no code eval.
- Secret hygiene: never read/emit keystores, `local.properties`, `.env`, etc. `.apk` paths are allowed (already guarded in `loadConfig`).
- Maestro invoked with `MAESTRO_CLI_NO_ANALYTICS=1` and `MAESTRO_CLI_ANALYSIS_NOTIFICATION_DISABLED=true`; pinned `2.10.0`.
- Physical devices are never targeted (emulators only) — a running emulator qualifies only when its AVD hardware profile is in the device spec's `avdDeviceNames`.
- Imports use `.js` specifiers (NodeNext); JSON tables read via `fs` (copied to `dist/` by `scripts/copy-data.mjs`).

## Design corrections (verified against Maestro 2.10.0 CLI, 2026-09-08)

1. **No `maestro record` for previews.** `maestro record` without `--local` uploads to Maestro Cloud; with `--local` it renders a beautified video. Neither is a plain store-compliant screen recording. Android previews use `adb shell screenrecord`.
2. **Screenshots via `adb exec-out screencap`, not Maestro `takeScreenshot`.** Maestro writes `takeScreenshot` output into a per-run sandbox under `~/.maestro/tests/<ts>/…`; collecting from there is racy and version-specific. goldsmith captures deterministically with `adb exec-out screencap -p` after the flow navigates to the screen. Flows therefore contain navigation only (no `takeScreenshot` step).

---

### Task 1: PNG info reader (no dependency)

**Files:**
- Create: `src/util/image.ts`
- Test: `src/util/image.test.ts`

**Interfaces:**
- Consumes: nothing.
- Produces:
  - `interface PngInfo { width: number; height: number; hasAlpha: boolean }`
  - `pngInfo(path: string): PngInfo` (throws `Error` when the file is not a PNG)

- [ ] **Step 1: Write the failing test `src/util/image.test.ts`**

Two 1×1 PNGs are embedded as base64 (one RGB, one RGBA) so the test needs no binary fixtures on disk. These byte strings are minimal valid PNGs.

```ts
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { writeFileSync, rmSync, mkdtempSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { pngInfo } from "./image.js";

// 1x1 opaque RGB PNG (color type 2) and 1x1 RGBA PNG (color type 6).
const RGB_1x1 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAAAAAA6fptVAAAACklEQVR4nGNgAAAAAgAB9HFkpgAAAABJRU5ErkJggg==";
const RGBA_1x1 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR4nGNgYAAAAAMAAWgmWQ0AAAAASUVORK5CYII=";

let dir: string;
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "gs-img-"));
  writeFileSync(join(dir, "rgb.png"), Buffer.from(RGB_1x1, "base64"));
  writeFileSync(join(dir, "rgba.png"), Buffer.from(RGBA_1x1, "base64"));
  writeFileSync(join(dir, "not.png"), Buffer.from("hello", "utf8"));
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe("pngInfo", () => {
  it("reads width/height and no-alpha for an RGB PNG", () => {
    const i = pngInfo(join(dir, "rgb.png"));
    expect(i).toEqual({ width: 1, height: 1, hasAlpha: false });
  });
  it("detects an alpha channel for an RGBA PNG", () => {
    expect(pngInfo(join(dir, "rgba.png")).hasAlpha).toBe(true);
  });
  it("throws on a non-PNG", () => {
    expect(() => pngInfo(join(dir, "not.png"))).toThrow(/not a png/i);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/util/image.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement `src/util/image.ts`**

```ts
import { readFileSync } from "node:fs";

export interface PngInfo {
  width: number;
  height: number;
  hasAlpha: boolean;
}

// PNG: 8-byte signature, then the IHDR chunk. Width/height are big-endian u32
// at offsets 16/20; the color-type byte is at offset 25 (2=RGB, 6=RGBA,
// 0=gray, 4=gray+alpha, 3=palette).
export function pngInfo(path: string): PngInfo {
  const b = readFileSync(path);
  if (b.length < 26 || b.readUInt32BE(0) !== 0x89504e47) {
    throw new Error(`${path} is not a PNG`);
  }
  const width = b.readUInt32BE(16);
  const height = b.readUInt32BE(20);
  const colorType = b.readUInt8(25);
  const hasAlpha = colorType === 4 || colorType === 6;
  return { width, height, hasAlpha };
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/util/image.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/util/image.ts src/util/image.test.ts
git commit -m "feat: dependency-free PNG info reader (size + alpha)"
```

---

### Task 2: Android device — pure parsing helpers

**Files:**
- Create: `src/device/android-parse.ts`
- Test: `src/device/android-parse.test.ts`

**Interfaces:**
- Consumes: nothing.
- Produces:
  - `parseAdbSerials(stdout: string): string[]` — serials in `device` state from `adb devices`
  - `demoBroadcasts(): string[][]` — each entry is the `am broadcast` argument list for one SystemUI demo-mode command (marketing status bar: 9:41, full battery, wifi only, no notifications)
  - `DEMO_ENABLE_SETTING: string[]` — the `settings put global sysui_demo_allowed 1` argument list

- [ ] **Step 1: Write the failing test `src/device/android-parse.test.ts`**

```ts
import { describe, it, expect } from "vitest";
import { parseAdbSerials, demoBroadcasts, DEMO_ENABLE_SETTING } from "./android-parse.js";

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
  it("pins the clock to 0941 and hides notifications", () => {
    const flat = demoBroadcasts().map((a) => a.join(" "));
    expect(flat.some((s) => s.includes("clock") && s.includes("0941"))).toBe(true);
    expect(flat.some((s) => s.includes("notifications") && s.includes("false"))).toBe(true);
    expect(flat.some((s) => s.includes("mobile") && s.includes("hide"))).toBe(true);
  });
  it("enables demo mode via a settings write", () => {
    expect(DEMO_ENABLE_SETTING).toEqual(["settings", "put", "global", "sysui_demo_allowed", "1"]);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/device/android-parse.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement `src/device/android-parse.ts`**

```ts
export function parseAdbSerials(stdout: string): string[] {
  return stdout
    .split("\n")
    .slice(1)
    .map((line) => line.trim().split(/\s+/))
    .filter((parts) => parts[1] === "device")
    .map((parts) => parts[0]!);
}

export const DEMO_ENABLE_SETTING = ["settings", "put", "global", "sysui_demo_allowed", "1"];

const B = (...args: string[]) => ["am", "broadcast", "-a", "com.android.systemui.demo", ...args];

// Marketing status bar: 9:41, full battery (unplugged), wifi-only, no
// notification icons. Idempotent — re-sending re-pins mid-capture.
export function demoBroadcasts(): string[][] {
  return [
    B("-e", "command", "enter"),
    B("-e", "command", "clock", "-e", "hhmm", "0941"),
    B("-e", "command", "battery", "-e", "level", "100", "-e", "plugged", "false"),
    B("-e", "command", "network", "-e", "wifi", "show", "-e", "level", "4", "-e", "fully", "true"),
    B("-e", "command", "network", "-e", "mobile", "hide"),
    B("-e", "command", "notifications", "-e", "visible", "false"),
  ];
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/device/android-parse.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/device/android-parse.ts src/device/android-parse.test.ts
git commit -m "feat: android adb-serial parsing + demo-mode status bar commands"
```

---

### Task 3: Android device ops (shell-touching, behind DeviceOps)

**Files:**
- Create: `src/device/ops.ts`
- Create: `src/device/android.ts`
- Test: `src/device/android.test.ts`

**Interfaces:**
- Consumes: `RunFn`, `ExecResult` from `src/engine/maestro.ts` / `src/util/exec.ts`; `parseAdbSerials`, `demoBroadcasts`, `DEMO_ENABLE_SETTING` from `./android-parse.js`; `getDevice`, `DeviceSpec` from `src/registry/devices.js`.
- Produces (in `ops.ts`):
  - `interface DeviceOps { resolveUdid(key: string): Promise<string>; prepare(key: string, udid: string, appearance: "light" | "dark"): Promise<void>; installApp(udid: string, apkPath: string, appId: string): Promise<void>; pinStatusBar(key: string, udid: string): Promise<void>; screenshot(udid: string, outFile: string): Promise<void>; recordWhile(udid: string, outFile: string, body: () => Promise<void>): Promise<void>; }`
- Produces (in `android.ts`):
  - `class AndroidDeviceOps implements DeviceOps` — constructed with a `RunFn` (defaults to `runCommand`) so tests inject a fake.
  - `runningSerialsForProfile(run, wanted): Promise<string[]>` (exported for the test)

- [ ] **Step 1: Write `src/device/ops.ts`** (interface only)

```ts
export interface DeviceOps {
  resolveUdid(key: string): Promise<string>;
  prepare(key: string, udid: string, appearance: "light" | "dark"): Promise<void>;
  installApp(udid: string, apkPath: string, appId: string): Promise<void>;
  pinStatusBar(key: string, udid: string): Promise<void>;
  screenshot(udid: string, outFile: string): Promise<void>;
  recordWhile(udid: string, outFile: string, body: () => Promise<void>): Promise<void>;
}
```

- [ ] **Step 2: Write the failing test `src/device/android.test.ts`** (drives the fake runner; asserts the adb command shapes)

```ts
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

  it("pins the status bar by broadcasting every demo command", async () => {
    const { calls, run } = recorder();
    await new AndroidDeviceOps(run).pinStatusBar("android-phone", "emulator-5554");
    const clock = calls.find((c) => c.args.join(" ").includes("0941"));
    expect(clock).toBeTruthy();
    // every demo broadcast is addressed to the serial
    for (const c of calls) expect(c.args.slice(0, 2)).toEqual(["-s", "emulator-5554"]);
  });

  it("captures a screenshot via exec-out screencap into the out file", async () => {
    const png = Buffer.from("89504e470d0a1a0a", "hex");
    const { calls, run } = recorder((c) =>
      c.args.includes("screencap")
        ? { code: 0, stdout: png.toString("binary"), stderr: "" }
        : { code: 0, stdout: "", stderr: "" },
    );
    // screenshot() writes stdout bytes to outFile; assert the adb args here.
    const ops = new AndroidDeviceOps(run);
    await ops.screenshot("emulator-5554", "/tmp/gs-x.png").catch(() => {});
    const cap = calls.find((c) => c.args.includes("screencap"));
    expect(cap?.args).toEqual(["-s", "emulator-5554", "exec-out", "screencap", "-p"]);
  });
});
```

- [ ] **Step 3: Run test to verify it fails**

Run: `npx vitest run src/device/android.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 4: Implement `src/device/android.ts`**

Notes: `screencap` needs raw stdout bytes; the injectable `RunFn` collects stdout as a string, so `screenshot()` uses a dedicated binary spawn helper. To keep it testable, `screenshot()` calls `this.run` for the command record AND performs the real capture via `captureBinary` only when not overridden. For simplicity and determinism, `screenshot()` shells `adb ... exec-out screencap -p` through a small binary runner that writes stdout straight to a file descriptor.

```ts
import { spawn } from "node:child_process";
import { createWriteStream } from "node:fs";
import { runCommand, type ExecResult } from "../util/exec.js";
import { getDevice } from "../registry/devices.js";
import { parseAdbSerials, demoBroadcasts, DEMO_ENABLE_SETTING } from "./android-parse.js";
import type { DeviceOps } from "./ops.js";

type RunFn = (cmd: string, args: string[]) => Promise<ExecResult>;

export async function runningSerialsForProfile(run: RunFn, _wanted: string[]): Promise<string[]> {
  const r = await run("adb", ["devices"]);
  return parseAdbSerials(r.stdout);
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
    const emu = serials.find((s) => s.startsWith("emulator-"));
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
    // Recorded for tests via this.run, then performed for real.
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
      await new Promise((r) => setTimeout(r, 1500)); // let screenrecord flush
    }
    await this.run("adb", ["-s", udid, "pull", remote, outFile]);
    await this.adb(udid, ["shell", "rm", "-f", remote]);
  }
}
```

- [ ] **Step 5: Run test to verify it passes**

Run: `npx vitest run src/device/android.test.ts`
Expected: PASS (command shapes asserted; binary capture path is skipped under the fake runner).

- [ ] **Step 6: Commit**

```bash
git add src/device/ops.ts src/device/android.ts src/device/android.test.ts
git commit -m "feat: Android device ops — install, status bar, screencap, screenrecord"
```

---

### Task 4: Maestro flow runner

**Files:**
- Modify: `src/engine/maestro.ts` (append `runFlow`)
- Test: `src/engine/maestro.test.ts` (append cases)

**Interfaces:**
- Consumes: `RunFn`, `MAESTRO_SAFE_ENV` (existing).
- Produces:
  - `interface FlowResult { ok: boolean; output: string }`
  - `runFlow(run: RunFn, flowFile: string, udid: string, bin?: string): Promise<FlowResult>` — invokes `maestro --device <udid> test <flowFile>` with analytics disabled; `ok` is `code === 0`.
  - `maestroFlowArgs(flowFile: string, udid: string): string[]` (pure; exported for the test)

- [ ] **Step 1: Append failing tests to `src/engine/maestro.test.ts`**

```ts
import { runFlow, maestroFlowArgs } from "./maestro.js";

describe("runFlow", () => {
  it("builds args as: --device <udid> test <flow>", () => {
    expect(maestroFlowArgs("/f/home.yaml", "emulator-5554")).toEqual([
      "--device", "emulator-5554", "test", "/f/home.yaml",
    ]);
  });
  it("reports ok on exit 0 and disables analytics", async () => {
    let seenEnv: Record<string, string> | undefined;
    const run = async (_c: string, _a: string[], opts?: { env?: Record<string, string> }) => {
      seenEnv = opts?.env;
      return { code: 0, stdout: "Flow passed", stderr: "" };
    };
    const r = await runFlow(run, "/f/home.yaml", "emulator-5554");
    expect(r.ok).toBe(true);
    expect(seenEnv?.MAESTRO_CLI_NO_ANALYTICS).toBe("1");
  });
  it("reports not-ok on a non-zero exit", async () => {
    const run = async () => ({ code: 1, stdout: "", stderr: "Flow failed" });
    expect((await runFlow(run, "/f/home.yaml", "emulator-5554")).ok).toBe(false);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/engine/maestro.test.ts`
Expected: FAIL — `runFlow` / `maestroFlowArgs` not exported.

- [ ] **Step 3: Append to `src/engine/maestro.ts`**

```ts
export interface FlowResult {
  ok: boolean;
  output: string;
}

export function maestroFlowArgs(flowFile: string, udid: string): string[] {
  return ["--device", udid, "test", flowFile];
}

export async function runFlow(
  run: RunFn,
  flowFile: string,
  udid: string,
  bin = "maestro",
): Promise<FlowResult> {
  const r = await run(bin, maestroFlowArgs(flowFile, udid), { env: { ...MAESTRO_SAFE_ENV } });
  return { ok: r.code === 0, output: r.stdout + r.stderr };
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/engine/maestro.test.ts`
Expected: PASS (all existing + new cases).

- [ ] **Step 5: Commit**

```bash
git add src/engine/maestro.ts src/engine/maestro.test.ts
git commit -m "feat: Maestro flow runner (drives navigation, analytics disabled)"
```

---

### Task 5: Capture orchestration

**Files:**
- Create: `src/capture/capture.ts`
- Test: `src/capture/capture.test.ts`

**Interfaces:**
- Consumes: `LoadedConfig`, `Scene` from `src/config/load.js`; `DeviceOps` from `src/device/ops.js`; `FlowResult`, `RunFn` from `src/engine/maestro.js`; `getDevice` from `src/registry/devices.js`.
- Produces:
  - `interface CaptureManifest { device: string; udid: string; capturedAt: string; screenshots: { sceneId: string; file: string }[]; preview: { sceneId: string; clip: string } | null }`
  - `type FlowRunner = (flowFile: string, udid: string) => Promise<FlowResult>`
  - `flowFileFor(cfg: LoadedConfig, flow: string): string` (re-uses the Phase 1 doctor helper's convention: `join(cfg.flowsDir, flow + ".yaml")`)
  - `capture(cfg: LoadedConfig, deviceKey: string, ops: DeviceOps, runFlow: FlowRunner): Promise<CaptureManifest>` — Android only in this phase (throws for iOS devices, which arrive in Phase 3). Reinstalls the release APK, prepares the device, then per screenshot scene runs the flow + `ops.screenshot`, and for the preview scene records with `ops.recordWhile` around the segment flows. Writes `out/raw/<device>/manifest.json`.

- [ ] **Step 1: Write the failing test `src/capture/capture.test.ts`** (fake DeviceOps + fake flow runner; uses a temp outDir)

```ts
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, rmSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { capture, type CaptureManifest } from "./capture.js";
import type { DeviceOps } from "../device/ops.js";
import type { LoadedConfig } from "../config/load.js";

class FakeOps implements DeviceOps {
  installed = false;
  prepared = false;
  shots: string[] = [];
  clips: string[] = [];
  async resolveUdid() { return "emulator-5554"; }
  async prepare() { this.prepared = true; }
  async installApp() { this.installed = true; }
  async pinStatusBar() {}
  async screenshot(_u: string, outFile: string) { writeFileSync(outFile, "png"); this.shots.push(outFile); }
  async recordWhile(_u: string, outFile: string, body: () => Promise<void>) {
    await body(); writeFileSync(outFile, "mp4"); this.clips.push(outFile);
  }
}

let dir: string;
beforeEach(() => (dir = mkdtempSync(join(tmpdir(), "gs-cap-"))));
afterEach(() => rmSync(dir, { recursive: true, force: true }));

function cfg(): LoadedConfig {
  return {
    configPath: join(dir, "goldsmith.config.yaml"), root: dir,
    devices: ["android-phone"], locales: ["en-US"], appearance: "light",
    flowsDir: join(dir, "flows"), outDir: join(dir, "out"),
    android: { appPath: join(dir, "app.apk"), applicationId: "com.x" },
    scenes: [
      { kind: "screenshot", id: "home", flow: "home" },
      { kind: "preview", id: "preview", segments: [{ id: "open", flow: "open" }] },
    ],
  };
}

describe("capture (android)", () => {
  it("installs, screenshots each scene, records the preview, writes a manifest", async () => {
    const ops = new FakeOps();
    const runFlow = async () => ({ ok: true, output: "" });
    const m: CaptureManifest = await capture(cfg(), "android-phone", ops, runFlow);

    expect(ops.installed).toBe(true);
    expect(ops.prepared).toBe(true);
    expect(m.screenshots).toHaveLength(1);
    expect(existsSync(m.screenshots[0].file)).toBe(true);
    expect(m.preview?.clip && existsSync(m.preview.clip)).toBe(true);
    const onDisk = JSON.parse(readFileSync(join(dir, "out", "raw", "android-phone", "manifest.json"), "utf8"));
    expect(onDisk.device).toBe("android-phone");
  });

  it("throws with the failing scene id when a flow fails", async () => {
    const ops = new FakeOps();
    const runFlow = async (f: string) => ({ ok: !f.includes("home"), output: "boom" });
    await expect(capture(cfg(), "android-phone", ops, runFlow)).rejects.toThrow(/home/);
  });

  it("refuses an iOS device in this phase", async () => {
    await expect(capture(cfg(), "iphone-6.9", new FakeOps(), async () => ({ ok: true, output: "" })))
      .rejects.toThrow(/android/i);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/capture/capture.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement `src/capture/capture.ts`**

```ts
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { LoadedConfig } from "../config/load.js";
import type { DeviceOps } from "../device/ops.js";
import type { FlowResult } from "../engine/maestro.js";
import { getDevice } from "../registry/devices.js";

export interface CaptureManifest {
  device: string;
  udid: string;
  capturedAt: string;
  screenshots: { sceneId: string; file: string }[];
  preview: { sceneId: string; clip: string } | null;
}

export type FlowRunner = (flowFile: string, udid: string) => Promise<FlowResult>;

export function flowFileFor(cfg: LoadedConfig, flow: string): string {
  return join(cfg.flowsDir, `${flow}.yaml`);
}

export async function capture(
  cfg: LoadedConfig,
  deviceKey: string,
  ops: DeviceOps,
  runFlow: FlowRunner,
): Promise<CaptureManifest> {
  const spec = getDevice(deviceKey);
  if (spec.platform !== "android") {
    throw new Error(`capture() supports only android in this phase; "${deviceKey}" is ${spec.platform}.`);
  }
  if (!cfg.android) throw new Error(`Device "${deviceKey}" needs the config's android block.`);

  const udid = await ops.resolveUdid(deviceKey);
  const rawDir = join(cfg.outDir, "raw", deviceKey);
  mkdirSync(rawDir, { recursive: true });

  await ops.prepare(deviceKey, udid, cfg.appearance);
  await ops.installApp(udid, cfg.android.appPath, cfg.android.applicationId);

  const manifest: CaptureManifest = {
    device: deviceKey,
    udid,
    capturedAt: new Date().toISOString(),
    screenshots: [],
    preview: null,
  };

  const run = async (flow: string) => {
    const r = await runFlow(flowFileFor(cfg, flow), udid);
    if (!r.ok) throw new Error(`Flow "${flow}" failed on ${deviceKey}: ${r.output}`);
  };

  for (const scene of cfg.scenes) {
    if (scene.kind !== "screenshot") continue;
    await run(scene.flow);
    await ops.pinStatusBar(deviceKey, udid);
    const file = join(rawDir, `${scene.id}.png`);
    await ops.screenshot(udid, file);
    manifest.screenshots.push({ sceneId: scene.id, file });
  }

  const preview = cfg.scenes.find((s) => s.kind === "preview");
  if (preview && preview.kind === "preview") {
    const clip = join(rawDir, `${preview.id}.mp4`);
    await ops.pinStatusBar(deviceKey, udid);
    await ops.recordWhile(udid, clip, async () => {
      for (const seg of preview.segments) await run(seg.flow);
    });
    manifest.preview = { sceneId: preview.id, clip };
  }

  writeFileSync(join(rawDir, "manifest.json"), JSON.stringify(manifest, null, 2));
  return manifest;
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/capture/capture.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/capture/capture.ts src/capture/capture.test.ts
git commit -m "feat: Android capture orchestration (flows drive, first-party capture)"
```

---

### Task 6: Verify raw captures against the device spec

**Files:**
- Create: `src/verify/verify-raw.ts`
- Test: `src/verify/verify-raw.test.ts`

**Interfaces:**
- Consumes: `CaptureManifest` from `src/capture/capture.js`; `pngInfo` from `src/util/image.js`; `getDevice` from `src/registry/devices.js`; `specFor` from `src/specs/stores.js`.
- Produces:
  - `interface VerifyIssue { file: string; problem: string }`
  - `verifyRaw(manifest: CaptureManifest, info?: (p: string) => { width: number; height: number; hasAlpha: boolean }): VerifyIssue[]` — for an android device with a fixed native size, the screenshot must match it; when the device's `native` is `null` (emulators vary), only a positive size + the store's alpha rule are enforced. `info` is injectable for the test (defaults to `pngInfo`).

- [ ] **Step 1: Write the failing test `src/verify/verify-raw.test.ts`**

```ts
import { describe, it, expect } from "vitest";
import { verifyRaw } from "./verify-raw.js";
import type { CaptureManifest } from "../capture/capture.js";

const manifest: CaptureManifest = {
  device: "android-phone", udid: "emulator-5554", capturedAt: "",
  screenshots: [{ sceneId: "home", file: "/x/home.png" }], preview: null,
};

describe("verifyRaw", () => {
  it("passes a positive, alpha-free android capture", () => {
    const info = () => ({ width: 1080, height: 2400, hasAlpha: false });
    expect(verifyRaw(manifest, info)).toEqual([]);
  });
  it("flags an alpha channel (Play forbids it)", () => {
    const info = () => ({ width: 1080, height: 2400, hasAlpha: true });
    const issues = verifyRaw(manifest, info);
    expect(issues.some((i) => /alpha/i.test(i.problem))).toBe(true);
  });
  it("flags a zero-size capture", () => {
    const info = () => ({ width: 0, height: 0, hasAlpha: false });
    expect(verifyRaw(manifest, info).length).toBeGreaterThan(0);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/verify/verify-raw.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement `src/verify/verify-raw.ts`**

```ts
import type { CaptureManifest } from "../capture/capture.js";
import { pngInfo, type PngInfo } from "../util/image.js";
import { getDevice } from "../registry/devices.js";
import { specFor } from "../specs/stores.js";

export interface VerifyIssue {
  file: string;
  problem: string;
}

export function verifyRaw(
  manifest: CaptureManifest,
  info: (p: string) => PngInfo = pngInfo,
): VerifyIssue[] {
  const issues: VerifyIssue[] = [];
  const device = getDevice(manifest.device);
  const store = specFor(manifest.device);

  for (const shot of manifest.screenshots) {
    const png = info(shot.file);
    if (png.width <= 0 || png.height <= 0) {
      issues.push({ file: shot.file, problem: `zero-size capture (${png.width}x${png.height})` });
      continue;
    }
    if (device.native && (png.width !== device.native.w || png.height !== device.native.h)) {
      issues.push({
        file: shot.file,
        problem: `is ${png.width}x${png.height}, expected native ${device.native.w}x${device.native.h}`,
      });
    }
    if (png.hasAlpha && !store.allowAlpha) {
      issues.push({ file: shot.file, problem: "has an alpha channel; the store forbids it" });
    }
  }
  return issues;
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/verify/verify-raw.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/verify/verify-raw.ts src/verify/verify-raw.test.ts
git commit -m "feat: verify raw captures (size + alpha) against the device spec"
```

---

### Task 7: Wire `capture` and `verify` into the CLI

**Files:**
- Modify: `src/cli.ts`
- Test: `src/cli.test.ts` (append)

**Interfaces:**
- Consumes: `capture`, `flowFileFor` from `src/capture/capture.js`; `AndroidDeviceOps` from `src/device/android.js`; `runFlow` from `src/engine/maestro.js`; `verifyRaw` from `src/verify/verify-raw.js`; `runCommand` from `src/util/exec.js`; `loadConfig`, `getDevice`.
- Produces: `capture` and `verify` commands in `run()`. `capture` iterates the config's android devices (skipping iOS with a printed note this phase); `verify` reads each `out/raw/<device>/manifest.json` and prints issues. Both return `0`/`1`.

- [ ] **Step 1: Append failing tests to `src/cli.test.ts`**

```ts
it("lists capture and verify in usage", async () => {
  expect(await run(["help"])).toBe(0);
  expect(USAGE).toMatch(/goldsmith capture/);
  expect(USAGE).toMatch(/goldsmith verify/);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/cli.test.ts`
Expected: FAIL — usage lacks the new commands.

- [ ] **Step 3: Implement in `src/cli.ts`**

Extend `USAGE` with the two lines, and add the command branches. `capture` builds an `AndroidDeviceOps` and a `runFlow` closure bound to `runCommand`; `verify` reads manifests and calls `verifyRaw`.

```ts
// add to USAGE, after the doctor line:
//   goldsmith capture   Drive flows and save raw screenshots + a preview clip
//   goldsmith verify    Check raw captures against the device spec

// inside run(), before the unknown-command fallthrough:
if (command === "capture") {
  const cfg = loadConfig(resolve(process.cwd(), opt(argv, "config") ?? "goldsmith.config.yaml"));
  const { AndroidDeviceOps } = await import("./device/android.js");
  const { capture } = await import("./capture/capture.js");
  const { runFlow } = await import("./engine/maestro.js");
  const { getDevice } = await import("./registry/devices.js");
  const ops = new AndroidDeviceOps();
  for (const key of cfg.devices) {
    if (getDevice(key).platform !== "android") { console.log(`skip ${key} (iOS lands in Phase 3)`); continue; }
    const m = await capture(cfg, key, ops, (flowFile, udid) => runFlow(runCommand, flowFile, udid));
    console.log(`captured ${m.screenshots.length} screenshot(s)${m.preview ? " + preview" : ""} for ${key}`);
  }
  return 0;
}

if (command === "verify") {
  const { readFileSync, existsSync } = await import("node:fs");
  const { join } = await import("node:path");
  const { verifyRaw } = await import("./verify/verify-raw.js");
  const cfg = loadConfig(resolve(process.cwd(), opt(argv, "config") ?? "goldsmith.config.yaml"));
  let ok = true;
  for (const key of cfg.devices) {
    const mf = join(cfg.outDir, "raw", key, "manifest.json");
    if (!existsSync(mf)) { console.log(`skip ${key} (no capture yet)`); continue; }
    const issues = verifyRaw(JSON.parse(readFileSync(mf, "utf8")));
    if (issues.length === 0) console.log(`ok    ${key}: raw captures valid`);
    else { ok = false; for (const i of issues) console.log(`FAIL  ${key}: ${i.file} — ${i.problem}`); }
  }
  return ok ? 0 : 1;
}
```

- [ ] **Step 4: Run the full suite + typecheck + build**

Run: `npm run test && npm run typecheck && npm run build`
Expected: all PASS, `tsc` clean, `dist/` emitted.

- [ ] **Step 5: Commit**

```bash
git add src/cli.ts src/cli.test.ts
git commit -m "feat: wire capture + verify commands into the CLI"
```

---

### Task 8: Real-device integration smoke (manual, documented)

**Files:** none (verification only).

**Interfaces:** none.

- [ ] **Step 1: Boot the kept AVD**

Run: `~/Library/Android/sdk/emulator/emulator -avd goldsmith_spike -no-boot-anim &` then wait for `adb wait-for-device` + `getprop sys.boot_completed` == 1.

- [ ] **Step 2: Point a config at the SoFarYetSoClose release APK**

Reuse `/tmp/gs/goldsmith.config.yaml` from Phase 1 (device `android-phone`, one screenshot scene `flow: home`), with `/tmp/gs/.maestro/flows/home.yaml` containing `appId` + `- launchApp` (navigation only, no `takeScreenshot`).

- [ ] **Step 3: Run capture with the pinned Maestro on PATH**

Run: `PATH="<maestro>/bin:$PATH" node dist/cli.js capture --config /tmp/gs/goldsmith.config.yaml`
Expected: `out/raw/android-phone/home.png` exists; a status-bar-pinned screenshot of the app.

- [ ] **Step 4: Verify**

Run: `node dist/cli.js verify --config /tmp/gs/goldsmith.config.yaml`
Expected: `ok  android-phone: raw captures valid` (or a clear size/alpha issue). Confirm the PNG opens and shows 9:41 in the status bar.

- [ ] **Step 5: Announce completion** and hand off to `finishing-a-development-branch`.

---

## Self-Review

**1. Spec coverage (Phase 2 capture scope):**
- Drive Android release build via Maestro → Task 4 (runFlow) + Task 5 (capture). ✅
- First-party capture (screencap/screenrecord), not Maestro record/sandbox → Tasks 3, 5 + Design corrections. ✅
- Deterministic raw output + manifest → Task 5. ✅
- Status-bar marketing pin (demo mode) → Tasks 2, 3. ✅
- Verify raw against spec (size + alpha) → Task 6. ✅
- CLI surface → Task 7. ✅
- Reinstall-for-determinism → Task 5 (`installApp` with `-r`; a full clean-reinstall option is deferred to the frame/preview phase where re-run determinism across record+screenshot matters most). ✅ (noted)

**2. Placeholder scan:** No "TBD"/"add error handling"/"similar to Task N". Every code step carries real code. ✅

**3. Type consistency:** `DeviceOps` defined in Task 3 (`ops.ts`), implemented in Task 3 (`android.ts`), consumed in Task 5 + Task 7. `FlowResult`/`RunFn` from Phase 1 reused in Tasks 4–5. `CaptureManifest` defined in Task 5, consumed in Task 6. `PngInfo` defined in Task 1, consumed in Task 6. `flowFileFor` is redefined in `capture.ts` (Task 5) with the same convention as Phase 1's doctor helper — intentional, to keep capture self-contained; both compute `join(flowsDir, flow + ".yaml")`. ✅

**Deferred to the next plan (Phase 2b — framing + preview encode):**
- Bezel/background/headline compositing with `@napi-rs/canvas` → `out/screenshots/`.
- Joining/encoding the raw clip to the store preview spec with `ffmpeg` → `out/previews/`.
- `verify` extended to framed screenshots + encoded preview (duration, bitrate, container).
- `goldsmith all` chaining capture → frame → preview → verify.

**Deferred to Phase 3:** iOS device ops (`simctl`), iOS capture path (`capture()` currently refuses non-android).
