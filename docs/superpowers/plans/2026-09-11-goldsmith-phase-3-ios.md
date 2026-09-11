# goldsmith Phase 3 — iOS Parity — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Bring the full pipeline to iOS — `goldsmith all` drives an iOS **simulator** through its Maestro flows, captures screenshots and a preview recording via `simctl`, then reuses the existing framing + preview-encode + verify stages, with App Store's hard preview bounds enforced.

**Architecture:** The `DeviceOps` interface and the frame/preview/verify stages are already platform-neutral. This phase adds an `IosDeviceOps` (backed by `xcrun simctl`), generalizes `capture.ts` and the CLI to dispatch device ops by platform, and extends `verify-preview` with the App Store duration/file-size limits. Maestro drives iOS simulators by udid exactly as it drives Android; capture uses first-party `simctl io screenshot` / `simctl io recordVideo` (mirroring the Android adb approach).

**Tech Stack:** TypeScript/Node 20+. No new npm dependencies. External: `xcrun simctl` (Xcode), Maestro `2.10.0`, system `ffmpeg` (reused). macOS-only for iOS (Android stays cross-platform).

**Spec:** `docs/superpowers/specs/2026-09-07-goldsmith-design.md`.

## Global Constraints

(Inherited from Phase 1/2/2b/2c.)
- Node ≥ 20.12.0; exact dependency pins; `npm ci`; declarative YAML config; no code eval.
- Imports use `.js` specifiers (NodeNext).
- External CLIs are invoked, never bundled; `doctor` verifies their presence.
- Physical devices are never targeted (simulators/emulators only).
- Maestro invoked with analytics disabled; pinned `2.10.0`.
- iOS screenshots must match the device's native size and carry no alpha after framing (already enforced by `verify-raw` / `verify-framed`).

## Design decisions (grounded 2026-09-11)

- **iOS capture is simulator-only via `simctl`:** `simctl io <udid> screenshot` for stills, `simctl io <udid> recordVideo` (stopped with SIGINT) for the preview. `recordVideo` writes a `.mov`; the existing ffmpeg preview stage transcodes any container to the store `.mp4`, so no change is needed there.
- **App Store preview bounds become HARD checks.** For `appstore` devices, `verify-preview` enforces duration ∈ [15, 30] s and file size ≤ `maxBytes` (both already in `stores.json`). For Play these stay unenforced (YouTube link).
- **Keyboard/locale pinning is deferred for iOS v1.** Typed-copy flows on iOS should be eyeballed (documented); the autocorrect-pinning trick (writing sim prefs while shut down) is a later refinement, not a blocker.
- **The frame/preview/verify orchestration loses its `skip iOS` guards** — those stages already work from manifests and device specs regardless of platform.

---

### Task 1: iOS simctl parsing helpers (pure)

**Files:**
- Create: `src/device/ios-parse.ts`
- Test: `src/device/ios-parse.test.ts`

**Interfaces:**
- Produces:
  - `pickSimulatorUdid(listJson: string, simulatorName: string): string | null` — from `simctl list devices available --json`, returns the udid of an available device whose `name` equals `simulatorName`, preferring the newest iOS runtime (runtime keys sort so `iOS-26-5` > `iOS-18-3`).
  - `statusBarOverrideArgs(udid: string): string[]` — the `simctl status_bar <udid> override ...` argument list for the marketing status bar (9:41, full battery/wifi/cellular).

- [ ] **Step 1: Write the failing test `src/device/ios-parse.test.ts`**

```ts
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
});

describe("statusBarOverrideArgs", () => {
  it("pins 9:41 and full indicators for the udid", () => {
    const a = statusBarOverrideArgs("U1").join(" ");
    expect(a.startsWith("status_bar U1 override")).toBe(true);
    expect(a).toContain("--time 9:41");
    expect(a).toContain("--batteryLevel 100");
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/device/ios-parse.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement `src/device/ios-parse.ts`**

```ts
interface SimDevice {
  udid: string;
  name: string;
  isAvailable?: boolean;
  state?: string;
}

// Sort iOS runtime identifiers newest-first by their numeric parts
// ("...iOS-26-5" before "...iOS-18-3").
function compareRuntimeDesc(a: string, b: string): number {
  const nums = (s: string) => (s.match(/\d+/g) ?? []).map(Number);
  const [an, bn] = [nums(a), nums(b)];
  for (let i = 0; i < Math.max(an.length, bn.length); i++) {
    const d = (bn[i] ?? 0) - (an[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}

export function pickSimulatorUdid(listJson: string, simulatorName: string): string | null {
  const byRuntime = (JSON.parse(listJson).devices ?? {}) as Record<string, SimDevice[]>;
  const runtimes = Object.keys(byRuntime)
    .filter((r) => r.includes("iOS"))
    .sort(compareRuntimeDesc);
  for (const runtime of runtimes) {
    const hit = byRuntime[runtime]?.find(
      (d) => d.name === simulatorName && d.isAvailable !== false,
    );
    if (hit) return hit.udid;
  }
  return null;
}

export function statusBarOverrideArgs(udid: string): string[] {
  return [
    "status_bar",
    udid,
    "override",
    "--time",
    "9:41",
    "--batteryState",
    "charged",
    "--batteryLevel",
    "100",
    "--wifiMode",
    "active",
    "--wifiBars",
    "3",
    "--cellularMode",
    "active",
    "--cellularBars",
    "4",
    "--dataNetwork",
    "5g",
  ];
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/device/ios-parse.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/device/ios-parse.ts src/device/ios-parse.test.ts
git commit -m "feat: iOS simctl parsing (device pick + status bar args)"
```

---

### Task 2: iOS device ops (simctl, behind DeviceOps)

**Files:**
- Create: `src/device/ios.ts`
- Test: `src/device/ios.test.ts`

**Interfaces:**
- Consumes: `runCommand`, `ExecResult` from `../util/exec.js`; `getDevice` from `../registry/devices.js`; `pickSimulatorUdid`, `statusBarOverrideArgs` from `./ios-parse.js`; `DeviceOps` from `./ops.js`.
- Produces: `class IosDeviceOps implements DeviceOps` — constructed with a `RunFn` (defaults to `runCommand`) so tests inject a fake. `installApp(udid, appPath, _bundleId)` runs `simctl install`; `screenshot` runs `simctl io <udid> screenshot`; `recordWhile` spawns `simctl io <udid> recordVideo` and stops it with SIGINT.

- [ ] **Step 1: Write the failing test `src/device/ios.test.ts`**

```ts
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
      c.args.includes("list") ? { code: 0, stdout: listJson, stderr: "" } : { code: 0, stdout: "", stderr: "" },
    );
    expect(await new IosDeviceOps(run).resolveUdid("iphone-6.9")).toBe("SIM-1");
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

  it("pins the status bar via simctl status_bar override", async () => {
    const { calls, run } = recorder();
    await new IosDeviceOps(run).pinStatusBar("iphone-6.9", "SIM-1");
    const sb = calls.find((c) => c.args.includes("override"));
    expect(sb?.args.join(" ")).toContain("--time 9:41");
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/device/ios.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement `src/device/ios.ts`**

```ts
import { spawn } from "node:child_process";
import { runCommand, type ExecResult } from "../util/exec.js";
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
    await this.simctl(["ui", udid, "appearance", appearance]);
    await this.pinStatusBar(key, udid);
  }

  async installApp(udid: string, appPath: string, _bundleId: string): Promise<void> {
    await this.simctl(["install", udid, appPath]);
  }

  async pinStatusBar(_key: string, udid: string): Promise<void> {
    await this.run("xcrun", ["simctl", ...statusBarOverrideArgs(udid)]);
  }

  async screenshot(udid: string, outFile: string): Promise<void> {
    await this.run("xcrun", ["simctl", "io", udid, "screenshot", outFile]);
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
    // Point the caller's expected path at what we actually wrote.
    if (mov !== outFile) await this.run("mv", ["-f", mov, outFile]).catch(() => {});
  }
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/device/ios.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/device/ios.ts src/device/ios.test.ts
git commit -m "feat: iOS device ops via simctl (boot/install/screenshot/record)"
```

---

### Task 3: Generalize capture to dispatch by platform

**Files:**
- Modify: `src/capture/capture.ts`
- Test: `src/capture/capture.test.ts` (replace the "refuses iOS" case with an iOS capture case)

**Interfaces:**
- No new exports. `capture(cfg, deviceKey, ops, runFlow)` now supports both platforms: it selects the app block (`cfg.android` for android, `cfg.ios` for ios) and no longer throws for iOS. `ops` is supplied by the caller (Android or iOS ops), so `capture` itself stays device-agnostic.

- [ ] **Step 1: Replace the platform guard + app selection in `src/capture/capture.ts`**

Replace:
```ts
  const spec = getDevice(deviceKey);
  if (spec.platform !== "android") {
    throw new Error(
      `capture() supports only android in this phase; "${deviceKey}" is ${spec.platform}.`,
    );
  }
  if (!cfg.android) throw new Error(`Device "${deviceKey}" needs the config's android block.`);
```
with:
```ts
  const spec = getDevice(deviceKey);
  const app =
    spec.platform === "android"
      ? cfg.android && { path: cfg.android.appPath, id: cfg.android.applicationId }
      : cfg.ios && { path: cfg.ios.appPath, id: cfg.ios.bundleId };
  if (!app) throw new Error(`Device "${deviceKey}" needs the config's ${spec.platform} block.`);
```
and change the install line from `cfg.android.appPath` / `cfg.android.applicationId` to `app.path` / `app.id`:
```ts
  await ops.installApp(udid, app.path, app.id);
```

- [ ] **Step 2: Update `src/capture/capture.test.ts`** — replace the `"refuses an iOS device in this phase"` test with an iOS capture test (first Read the file for the gate):

```ts
  it("captures an iOS device using the ios app block", async () => {
    const ops = new FakeOps();
    const iosCfg = { ...cfg(), devices: ["iphone-6.9"], ios: { appPath: join(dir, "App.app"), bundleId: "com.x" } };
    const m = await capture(iosCfg, "iphone-6.9", ops, async () => ({ ok: true, output: "" }));
    expect(ops.installed).toBe(true);
    expect(m.screenshots).toHaveLength(1);
  });

  it("throws when the ios block is missing for an ios device", async () => {
    const noIos = { ...cfg(), devices: ["iphone-6.9"], ios: undefined };
    await expect(
      capture(noIos, "iphone-6.9", new FakeOps(), async () => ({ ok: true, output: "" })),
    ).rejects.toThrow(/ios block/i);
  });
```
(The existing android capture tests stay unchanged.)

- [ ] **Step 3: Run the capture tests**

Run: `npx vitest run src/capture/capture.test.ts`
Expected: PASS (android + iOS paths).

- [ ] **Step 4: Commit**

```bash
git add src/capture/capture.ts src/capture/capture.test.ts
git commit -m "feat: capture dispatches by platform (android + iOS app blocks)"
```

---

### Task 4: App Store preview bounds in verify-preview

**Files:**
- Modify: `src/verify/verify-preview.ts`
- Test: `src/verify/verify-preview.test.ts` (append)

**Interfaces:**
- `verifyPreview(deviceKey: string, info: VideoInfo, fileBytes?: number): VerifyIssue[]` — new optional `fileBytes`. For an `appstore` device with a bounded preview spec, additionally enforce `minSeconds ≤ durationSec ≤ maxSeconds` and (when `fileBytes` is given and `maxBytes > 0`) `fileBytes ≤ maxBytes`. Play behavior is unchanged.

- [ ] **Step 1: Append failing tests to `src/verify/verify-preview.test.ts`** (first Read for the gate)

```ts
import { specFor } from "../specs/stores.js";

describe("verifyPreview App Store bounds", () => {
  const iosOk = { codecName: "h264", pixFmt: "yuv420p", width: 1320, height: 2868, durationSec: 20 };
  it("passes a 20s App Store clip within size", () => {
    expect(verifyPreview("iphone-6.9", iosOk, 1_000_000)).toEqual([]);
  });
  it("flags a too-short App Store clip (<15s)", () => {
    expect(verifyPreview("iphone-6.9", { ...iosOk, durationSec: 10 }).length).toBeGreaterThan(0);
  });
  it("flags an oversized App Store clip", () => {
    const max = specFor("iphone-6.9").preview!.maxBytes;
    expect(verifyPreview("iphone-6.9", iosOk, max + 1).length).toBeGreaterThan(0);
  });
  it("does not enforce duration bounds for Play", () => {
    const playOk = { codecName: "h264", pixFmt: "yuv420p", width: 1080, height: 1920, durationSec: 8 };
    expect(verifyPreview("android-phone", playOk)).toEqual([]);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/verify/verify-preview.test.ts`
Expected: FAIL — duration/size bounds not enforced yet.

- [ ] **Step 3: Extend `src/verify/verify-preview.ts`** — after the existing checks, before `return issues`:

```ts
  if (store.store === "appstore" && store.preview) {
    const { minSeconds, maxSeconds, maxBytes } = store.preview;
    if (info.durationSec < minSeconds || info.durationSec > maxSeconds) {
      issues.push({
        file,
        problem: `duration ${info.durationSec.toFixed(1)}s is outside ${minSeconds}-${maxSeconds}s`,
      });
    }
    if (fileBytes != null && maxBytes > 0 && fileBytes > maxBytes) {
      issues.push({ file, problem: `file is ${fileBytes} bytes, over the ${maxBytes} limit` });
    }
  }
```
(Add `fileBytes?: number` to the signature.)

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/verify/verify-preview.test.ts`
Expected: PASS (Android cases still pass; iOS bounds enforced).

- [ ] **Step 5: Commit**

```bash
git add src/verify/verify-preview.ts src/verify/verify-preview.test.ts
git commit -m "feat: enforce App Store preview duration + size bounds"
```

---

### Task 5: CLI dispatches iOS; doctor gains a simctl check

**Files:**
- Modify: `src/cli.ts`
- Modify: `src/doctor.ts`, `src/doctor.test.ts`
- Test: `src/cli.test.ts` (append)

**Interfaces:**
- CLI: `captureDevices` picks `AndroidDeviceOps` or `IosDeviceOps` by platform; the `skip ${key} (iOS...)` guards are removed from `captureDevices`, `frameDevices`, `previewDevices`, and `verifyDevices`; the preview verify block passes the file size to `verifyPreview`.
- doctor: one more check `simctl` (only meaningful on macOS; ok when `xcrun simctl help` exits 0 OR there is no iOS device in the config).

- [ ] **Step 1: Append failing test to `src/cli.test.ts`** — a light assertion that iOS is no longer skipped in usage/paths is hard to unit-test without a device; instead assert the new doctor check is present via `doctor.test.ts` (Step 3) and keep a CLI smoke that `all` on an all-iOS config does not immediately print a skip line. Practical minimal test:

```ts
it("does not hard-skip iOS devices in the frame stage", async () => {
  // frameDevice is exercised elsewhere; here we assert the guard text is gone.
  const src = await import("node:fs").then((fs) =>
    fs.readFileSync(new URL("./cli.ts", import.meta.url), "utf8"),
  );
  expect(src).not.toMatch(/skip \$\{key\} \(iOS lands in Phase 3\)/);
});
```

- [ ] **Step 2: Implement the CLI changes in `src/cli.ts`** (first Read for the gate):
  - Import `IosDeviceOps` from `./device/ios.js` and `statSync` from `node:fs`.
  - In `captureDevices`, replace the skip + `new AndroidDeviceOps()` with per-device dispatch:
    ```ts
    for (const key of cfg.devices) {
      const ops = isAndroid(key) ? new AndroidDeviceOps() : new IosDeviceOps();
      const m = await capture(cfg, key, ops, (flowFile, udid) => runFlow(runCommand, flowFile, udid));
      console.log(`captured ${m.screenshots.length} screenshot(s)${m.preview ? " + preview" : ""} for ${key}`);
    }
    ```
  - Remove the `if (!isAndroid(key)) { console.log("skip ...") ; continue; }` blocks in `frameDevices` and `previewDevices`.
  - In `verifyDevices`, pass the size to `verifyPreview`: `const info = await probeVideo(runCommand, pv); const issues = verifyPreview(key, info, statSync(pv).size);`

- [ ] **Step 3: Add a `simctl` check to `src/doctor.ts`** and a test in `src/doctor.test.ts`:
  - doctor: only add the check when the config targets an iOS device (`cfg.devices.some((d) => getDevice(d).platform === "ios")`); ok when `env.run("xcrun", ["simctl", "help"])` exits 0.
  - test: with the android-only `cfg`, assert there is **no** `simctl` check; add a second `cfg` with `devices: ["iphone-6.9"]` + an `ios` block and assert the `simctl` check exists.

- [ ] **Step 4: Full suite + typecheck + build**

Run: `npm run test && npm run typecheck && npm run build`
Expected: all PASS, `dist/` emitted.

- [ ] **Step 5: Commit**

```bash
git add src/cli.ts src/cli.test.ts src/doctor.ts src/doctor.test.ts
git commit -m "feat: CLI dispatches iOS ops; doctor checks simctl when iOS is targeted"
```

---

### Task 6: Real integration smoke (iOS simulator)

**Files:** none (verification only). **Requires an iOS simulator `.app` build** (Release-iphonesimulator) of any app; if none is available, record this task as deferred with a note and rely on the unit tests.

- [ ] **Step 1: Ensure a simulator + app**

`xcrun simctl list devices available | grep "iPhone 17 Pro Max"` (create if missing). Build or obtain an app for the simulator (`.app`), note its path + bundle id.

- [ ] **Step 2: Point a config at the iOS app**

`/tmp/gs-ios/goldsmith.config.yaml` with `devices: [iphone-6.9]`, an `ios:` block (`appPath` to the `.app`, `bundleId`), one screenshot scene + one preview scene, and Maestro flows under `.maestro/flows`.

- [ ] **Step 3: Run the pipeline**

Run (Maestro + ffmpeg on PATH): `node dist/cli.js all --config /tmp/gs-ios/goldsmith.config.yaml`
Expected: capture (`simctl` screenshot + recordVideo) → frame → preview → verify all pass; framed PNG at 1320×2868, preview `h264`/`yuv420p`, duration 15-30s.

- [ ] **Step 4: Eyeball** the framed iPhone screenshot and confirm the 9:41 status bar.

- [ ] **Step 5:** Announce completion and hand off to `finishing-a-development-branch`.

---

## Self-Review

**1. Spec coverage (iOS parity scope):**
- iOS capture via simctl (screenshot + record) → Tasks 1–2. ✅
- Platform-dispatched capture + CLI → Tasks 3, 5. ✅
- Reuse framing + preview encode unchanged → guards removed in Task 5; no frame/preview code change needed. ✅
- App Store preview bounds enforced → Task 4. ✅
- doctor simctl prerequisite → Task 5. ✅

**2. Placeholder scan:** Task 5's CLI/doctor edits are described against already-shown patterns (mirroring the Android dispatch and the existing doctor checks), with the genuinely new snippets shown literally; Tasks 1–4 carry full code. The Task 5 Step 1 test reads the source to assert the guard text is gone — a pragmatic guard against regressing the skip. No "TBD"/vague error handling.

**3. Type consistency:** `DeviceOps` implemented identically by `IosDeviceOps` (Task 2) and consumed by `capture`/CLI unchanged. `VideoInfo`/`VerifyIssue` reused. `pickSimulatorUdid`/`statusBarOverrideArgs` defined in Task 1, used in Task 2. `verifyPreview`'s new optional `fileBytes` is backward-compatible with the Phase 2c Android call (which omits it).

**Deferred:**
- iOS keyboard/locale autocorrect pinning (typed-copy exactness) — eyeball for now.
- Device bezel art + bundled font (cross-platform polish).
- tvOS / iPad-specific App Store preview sizes beyond the single iPad entry.
- Task 6 integration is gated on having a simulator `.app`; unit tests cover the logic regardless.
