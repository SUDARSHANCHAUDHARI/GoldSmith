# goldsmith Phase 2c — Preview Encode — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Encode the raw preview screen-recording into a store-friendly H.264/yuv420p clip with `goldsmith preview`, verify it with `ffprobe`, add an `ffmpeg` check to `goldsmith doctor`, and extend `goldsmith all` to capture → frame → preview → verify.

**Architecture:** The raw preview `.mp4` is already produced by Phase 2 capture (`adb screenrecord` → `out/raw/<device>/preview.mp4`). This phase adds a thin `ffmpeg`/`ffprobe` wrapper (pure arg builders + a JSON probe parser, so logic is unit-tested without running the binaries), a preview orchestration step that scales/encodes each raw clip to `out/previews/<device>/<locale>/preview.mp4`, and a probe-based verifier. `ffmpeg`/`ffprobe` are system-installed and checked by `doctor` (no bundled binary — same posture as Maestro).

**Tech Stack:** TypeScript/Node 20+. No new npm dependencies. External: system `ffmpeg` + `ffprobe` (8.x confirmed present).

**Spec:** `docs/superpowers/specs/2026-09-07-goldsmith-design.md`.

## Global Constraints

(Inherited from Phase 1/2/2b.)
- Node ≥ 20.12.0; exact dependency pins; `npm ci`; no code-eval config.
- Imports use `.js` specifiers (NodeNext).
- External CLIs are invoked, never bundled; `doctor` verifies their presence.
- Android-only this phase (iOS devices are skipped, as in capture/frame). The encode itself is platform-agnostic and will be reused by Phase 3 unchanged.

## Design decisions (grounded 2026-09-09)

- **Preview target size = the device's store screenshot width, height auto from the raw aspect** (`scale=W:-2` keeps the height divisible by 2 for yuv420p). No fixed preview height and no new registry field; avoids distorting the ~1280×2856 raw capture.
- **Audio is dropped** (`-an`). `screenrecord` has no audio track, and Play (a YouTube link) needs none; Apple treats preview audio as optional. Phase 3 can add an audio path if wanted.
- **Duration bounds (15–30s) are NOT enforced for Play.** Play takes no video upload (the clip is posted to YouTube), so the bound is informational here; it becomes a hard check for iOS/App Store in Phase 3.
- **`+faststart`** is set so the moov atom is at the front (smoother streaming/upload).

---

### Task 1: ffmpeg/ffprobe wrapper (pure arg builders + probe parser)

**Files:**
- Create: `src/engine/ffmpeg.ts`
- Test: `src/engine/ffmpeg.test.ts`

**Interfaces:**
- Consumes: `RunFn`, `ExecResult` from `../util/exec.js` / `../engine/maestro.js`.
- Produces:
  - `interface PreviewEncodeSpec { fps: number; videoBitrate: string; pixelFormat: string }`
  - `encodeArgs(rawPath: string, outPath: string, width: number, spec: PreviewEncodeSpec): string[]`
  - `probeArgs(path: string): string[]`
  - `interface VideoInfo { codecName: string; pixFmt: string; width: number; height: number; durationSec: number }`
  - `parseProbe(json: string): VideoInfo`
  - `encodePreview(run: RunFn, rawPath: string, outPath: string, width: number, spec: PreviewEncodeSpec): Promise<void>` (throws on non-zero ffmpeg exit)
  - `probeVideo(run: RunFn, path: string): Promise<VideoInfo>`

- [ ] **Step 1: Write the failing test `src/engine/ffmpeg.test.ts`**

```ts
import { describe, it, expect } from "vitest";
import { encodeArgs, probeArgs, parseProbe, encodePreview, probeVideo } from "./ffmpeg.js";
import type { ExecResult } from "../util/exec.js";

const spec = { fps: 30, videoBitrate: "11M", pixelFormat: "yuv420p" };

describe("encodeArgs", () => {
  it("scales to the target width, sets fps/codec/pixfmt/bitrate, drops audio", () => {
    const a = encodeArgs("/raw.mp4", "/out.mp4", 1080, spec).join(" ");
    expect(a).toContain("-i /raw.mp4");
    expect(a).toContain("scale=1080:-2");
    expect(a).toContain("fps=30");
    expect(a).toContain("-c:v libx264");
    expect(a).toContain("-pix_fmt yuv420p");
    expect(a).toContain("-b:v 11M");
    expect(a).toContain("-an");
    expect(a.endsWith("/out.mp4")).toBe(true);
  });
});

describe("parseProbe", () => {
  it("reads codec, pix_fmt, dimensions and duration from ffprobe json", () => {
    const json = JSON.stringify({
      streams: [{ codec_name: "h264", pix_fmt: "yuv420p", width: 1080, height: 2408 }],
      format: { duration: "18.5" },
    });
    expect(parseProbe(json)).toEqual({
      codecName: "h264",
      pixFmt: "yuv420p",
      width: 1080,
      height: 2408,
      durationSec: 18.5,
    });
  });
  it("throws on json with no video stream", () => {
    expect(() => parseProbe(JSON.stringify({ streams: [], format: {} }))).toThrow(/stream/i);
  });
});

describe("encodePreview / probeVideo", () => {
  it("throws when ffmpeg exits non-zero", async () => {
    const run = async (): Promise<ExecResult> => ({ code: 1, stdout: "", stderr: "boom" });
    await expect(encodePreview(run, "/raw.mp4", "/out.mp4", 1080, spec)).rejects.toThrow(/ffmpeg/i);
  });
  it("returns parsed info from probeVideo", async () => {
    const json = JSON.stringify({
      streams: [{ codec_name: "h264", pix_fmt: "yuv420p", width: 1080, height: 2408 }],
      format: { duration: "20" },
    });
    const run = async (): Promise<ExecResult> => ({ code: 0, stdout: json, stderr: "" });
    expect((await probeVideo(run, "/out.mp4")).width).toBe(1080);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/engine/ffmpeg.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement `src/engine/ffmpeg.ts`**

```ts
import type { ExecResult } from "../util/exec.js";
import type { RunFn } from "./maestro.js";

export interface PreviewEncodeSpec {
  fps: number;
  videoBitrate: string;
  pixelFormat: string;
}

export interface VideoInfo {
  codecName: string;
  pixFmt: string;
  width: number;
  height: number;
  durationSec: number;
}

export function encodeArgs(
  rawPath: string,
  outPath: string,
  width: number,
  spec: PreviewEncodeSpec,
): string[] {
  return [
    "-y",
    "-i",
    rawPath,
    "-vf",
    `scale=${width}:-2,fps=${spec.fps}`,
    "-c:v",
    "libx264",
    "-pix_fmt",
    spec.pixelFormat,
    "-b:v",
    spec.videoBitrate,
    "-an",
    "-movflags",
    "+faststart",
    outPath,
  ];
}

export function probeArgs(path: string): string[] {
  return [
    "-v",
    "error",
    "-select_streams",
    "v:0",
    "-show_entries",
    "stream=codec_name,pix_fmt,width,height",
    "-show_entries",
    "format=duration",
    "-of",
    "json",
    path,
  ];
}

export function parseProbe(json: string): VideoInfo {
  const data = JSON.parse(json) as {
    streams?: Array<{ codec_name?: string; pix_fmt?: string; width?: number; height?: number }>;
    format?: { duration?: string };
  };
  const s = data.streams?.[0];
  if (!s || s.width == null || s.height == null) {
    throw new Error("ffprobe returned no video stream");
  }
  return {
    codecName: s.codec_name ?? "",
    pixFmt: s.pix_fmt ?? "",
    width: s.width,
    height: s.height,
    durationSec: Number(data.format?.duration ?? 0),
  };
}

export async function encodePreview(
  run: RunFn,
  rawPath: string,
  outPath: string,
  width: number,
  spec: PreviewEncodeSpec,
): Promise<void> {
  const r: ExecResult = await run("ffmpeg", encodeArgs(rawPath, outPath, width, spec));
  if (r.code !== 0) throw new Error(`ffmpeg failed (${r.code}): ${r.stderr.slice(0, 400)}`);
}

export async function probeVideo(run: RunFn, path: string): Promise<VideoInfo> {
  const r = await run("ffprobe", probeArgs(path));
  if (r.code !== 0) throw new Error(`ffprobe failed (${r.code}): ${r.stderr.slice(0, 400)}`);
  return parseProbe(r.stdout);
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/engine/ffmpeg.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/engine/ffmpeg.ts src/engine/ffmpeg.test.ts
git commit -m "feat: ffmpeg/ffprobe wrapper (encode args + probe parser)"
```

---

### Task 2: Preview orchestration

**Files:**
- Create: `src/preview/preview.ts`
- Test: `src/preview/preview.test.ts`

**Interfaces:**
- Consumes: `LoadedConfig` from `../config/load.js`; `CaptureManifest` from `../capture/capture.js`; `specFor` from `../specs/stores.js`; `encodePreview`, `PreviewEncodeSpec` from `../engine/ffmpeg.js`; `RunFn` from `../engine/maestro.js`.
- Produces:
  - `type EncodeFn = (rawPath: string, outPath: string, width: number, spec: PreviewEncodeSpec) => Promise<void>`
  - `previewDevice(cfg: LoadedConfig, deviceKey: string, locale: string, encode?: EncodeFn): Promise<string | null>` — reads `out/raw/<device>/manifest.json`; if it has no preview, returns `null`; otherwise encodes the raw clip to `out/previews/<device>/<locale>/preview.mp4` at the device's store width and returns that path. Uses `runCommand` by default via a thin wrapper of `encodePreview`.

- [ ] **Step 1: Write the failing test `src/preview/preview.test.ts`**

```ts
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, rmSync, mkdirSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { previewDevice } from "./preview.js";
import type { LoadedConfig } from "../config/load.js";

let dir: string;
beforeEach(() => (dir = mkdtempSync(join(tmpdir(), "gs-prev-"))));
afterEach(() => rmSync(dir, { recursive: true, force: true }));

function cfg(): LoadedConfig {
  return {
    configPath: join(dir, "c.yaml"), root: dir,
    devices: ["android-phone"], locales: ["en-US"], appearance: "light",
    flowsDir: join(dir, "flows"), outDir: join(dir, "out"),
    theme: { background: "#fff", headlineColor: "#000", subheadColor: "#333",
      deviceWidthRatio: 0.82, copyHeightRatio: 0.22 },
    android: { appPath: join(dir, "app.apk"), applicationId: "com.x" },
    scenes: [{ kind: "preview", id: "preview", segments: [{ id: "open", flow: "open" }] }],
  };
}

function writeManifest(hasPreview: boolean) {
  const raw = join(dir, "out", "raw", "android-phone");
  mkdirSync(raw, { recursive: true });
  if (hasPreview) writeFileSync(join(raw, "preview.mp4"), "rawclip");
  writeFileSync(join(raw, "manifest.json"), JSON.stringify({
    device: "android-phone", udid: "x", capturedAt: "", screenshots: [],
    preview: hasPreview ? { sceneId: "preview", clip: join(raw, "preview.mp4") } : null,
  }));
}

describe("previewDevice", () => {
  it("encodes the raw clip to the previews path at the store width", async () => {
    writeManifest(true);
    let seenWidth: number | undefined;
    const encode = async (_r: string, out: string, width: number) => {
      seenWidth = width; writeFileSync(out, "encoded");
    };
    const outPath = await previewDevice(cfg(), "android-phone", "en-US", encode);
    expect(outPath && existsSync(outPath)).toBe(true);
    expect(outPath!.endsWith(join("previews", "android-phone", "en-US", "preview.mp4"))).toBe(true);
    expect(seenWidth).toBe(1080); // android-phone store width
  });

  it("returns null when the manifest has no preview", async () => {
    writeManifest(false);
    const encode = async () => {};
    expect(await previewDevice(cfg(), "android-phone", "en-US", encode)).toBeNull();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/preview/preview.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement `src/preview/preview.ts`**

```ts
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { LoadedConfig } from "../config/load.js";
import type { CaptureManifest } from "../capture/capture.js";
import { specFor } from "../specs/stores.js";
import { encodePreview, type PreviewEncodeSpec } from "../engine/ffmpeg.js";
import { runCommand } from "../util/exec.js";

export type EncodeFn = (
  rawPath: string,
  outPath: string,
  width: number,
  spec: PreviewEncodeSpec,
) => Promise<void>;

const defaultEncode: EncodeFn = (rawPath, outPath, width, spec) =>
  encodePreview(runCommand, rawPath, outPath, width, spec);

export async function previewDevice(
  cfg: LoadedConfig,
  deviceKey: string,
  locale: string,
  encode: EncodeFn = defaultEncode,
): Promise<string | null> {
  const rawDir = join(cfg.outDir, "raw", deviceKey);
  const manifest = JSON.parse(
    readFileSync(join(rawDir, "manifest.json"), "utf8"),
  ) as CaptureManifest;
  if (!manifest.preview) return null;

  const store = specFor(deviceKey);
  if (!store.preview) return null;
  const spec: PreviewEncodeSpec = {
    fps: store.preview.fps,
    videoBitrate: store.preview.videoBitrate,
    pixelFormat: store.preview.pixelFormat,
  };

  const outDir = join(cfg.outDir, "previews", deviceKey, locale);
  mkdirSync(outDir, { recursive: true });
  const outPath = join(outDir, "preview.mp4");
  await encode(manifest.preview.clip, outPath, store.screenshot.w, spec);
  return outPath;
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/preview/preview.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/preview/preview.ts src/preview/preview.test.ts
git commit -m "feat: preview orchestration (raw clip -> encoded store preview)"
```

---

### Task 3: Verify the encoded preview

**Files:**
- Create: `src/verify/verify-preview.ts`
- Test: `src/verify/verify-preview.test.ts`

**Interfaces:**
- Consumes: `VideoInfo` from `../engine/ffmpeg.js`; `specFor` from `../specs/stores.js`; `VerifyIssue` from `./verify-raw.js`.
- Produces:
  - `verifyPreview(deviceKey: string, info: VideoInfo): VerifyIssue[]` — the encoded clip must be `h264`, `yuv420p`, width equal to the device store width, height positive and even, and non-zero duration. (Duration 15–30s is NOT enforced for Play; that becomes a hard check for iOS in Phase 3.)

- [ ] **Step 1: Write the failing test `src/verify/verify-preview.test.ts`**

```ts
import { describe, it, expect } from "vitest";
import { verifyPreview } from "./verify-preview.js";
import type { VideoInfo } from "../engine/ffmpeg.js";

const ok: VideoInfo = { codecName: "h264", pixFmt: "yuv420p", width: 1080, height: 2408, durationSec: 18 };

describe("verifyPreview", () => {
  it("passes a well-formed h264/yuv420p clip at the store width", () => {
    expect(verifyPreview("android-phone", ok)).toEqual([]);
  });
  it("flags a wrong codec", () => {
    expect(verifyPreview("android-phone", { ...ok, codecName: "hevc" }).length).toBeGreaterThan(0);
  });
  it("flags a wrong pixel format", () => {
    expect(verifyPreview("android-phone", { ...ok, pixFmt: "yuv444p" }).length).toBeGreaterThan(0);
  });
  it("flags an odd height", () => {
    expect(verifyPreview("android-phone", { ...ok, height: 2407 }).length).toBeGreaterThan(0);
  });
  it("flags a zero-duration clip", () => {
    expect(verifyPreview("android-phone", { ...ok, durationSec: 0 }).length).toBeGreaterThan(0);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/verify/verify-preview.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement `src/verify/verify-preview.ts`**

```ts
import type { VideoInfo } from "../engine/ffmpeg.js";
import { specFor } from "../specs/stores.js";
import type { VerifyIssue } from "./verify-raw.js";

export function verifyPreview(deviceKey: string, info: VideoInfo): VerifyIssue[] {
  const store = specFor(deviceKey);
  const width = store.screenshot.w;
  const file = "preview.mp4";
  const issues: VerifyIssue[] = [];

  if (info.codecName !== "h264") {
    issues.push({ file, problem: `codec is ${info.codecName}, expected h264` });
  }
  if (store.preview && info.pixFmt !== store.preview.pixelFormat) {
    issues.push({ file, problem: `pixel format is ${info.pixFmt}, expected ${store.preview.pixelFormat}` });
  }
  if (info.width !== width) {
    issues.push({ file, problem: `width is ${info.width}, expected ${width}` });
  }
  if (info.height <= 0 || info.height % 2 !== 0) {
    issues.push({ file, problem: `height ${info.height} must be positive and even` });
  }
  if (info.durationSec <= 0) {
    issues.push({ file, problem: "duration is zero" });
  }
  return issues;
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/verify/verify-preview.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/verify/verify-preview.ts src/verify/verify-preview.test.ts
git commit -m "feat: verify encoded preview (codec/pixfmt/size/duration)"
```

---

### Task 4: Add an ffmpeg check to `doctor`

**Files:**
- Modify: `src/doctor.ts` (add an `ffmpeg` check)
- Test: `src/doctor.test.ts` (append)

**Interfaces:**
- Consumes: the existing `DoctorEnv.run` (`RunFn`).
- Produces: one more `DoctorCheck` named `ffmpeg`, ok when `ffmpeg -version` exits 0.

- [ ] **Step 1: Append failing test to `src/doctor.test.ts`** (first Read the file for the gate)

```ts
it("passes an ffmpeg check when ffmpeg -version exits 0", async () => {
  const r = await doctor(cfg, { run: okRun, exists: () => true, nodeVersion: "20.12.0" });
  expect(r.checks.find((c) => c.name === "ffmpeg")?.ok).toBe(true);
});
it("fails the ffmpeg check when ffmpeg is absent", async () => {
  const run = async (cmd: string): Promise<ExecResult> =>
    cmd === "ffmpeg" ? { code: 127, stdout: "", stderr: "" } : { code: 0, stdout: "2.10.0", stderr: "" };
  const r = await doctor(cfg, { run, exists: () => true, nodeVersion: "20.12.0" });
  expect(r.checks.find((c) => c.name === "ffmpeg")?.ok).toBe(false);
});
```
(Note: `okRun` currently returns "2.10.0" for every command, so `ffmpeg -version` returns code 0 — the pass case holds. The fail case injects a per-command runner.)

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/doctor.test.ts`
Expected: FAIL — no `ffmpeg` check yet.

- [ ] **Step 3: Implement in `src/doctor.ts`** — after the maestro check, add:

```ts
  const ff = await env.run("ffmpeg", ["-version"]);
  checks.push({
    name: "ffmpeg",
    ok: ff.code === 0,
    detail: ff.code === 0 ? "present" : "ffmpeg not found (needed for preview encode)",
  });
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/doctor.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/doctor.ts src/doctor.test.ts
git commit -m "feat: doctor checks for ffmpeg (preview encode prerequisite)"
```

---

### Task 5: Wire `preview` into the CLI + extend `all` and `verify`

**Files:**
- Modify: `src/cli.ts`
- Test: `src/cli.test.ts` (append)

**Interfaces:**
- Consumes: `previewDevice` from `./preview/preview.js`; `probeVideo` from `./engine/ffmpeg.js`; `verifyPreview` from `./verify/verify-preview.js`; `runCommand`.
- Produces: `goldsmith preview` (encodes for each android device+locale); `all` becomes capture → frame → preview → verify; `verify` additionally probes and checks each existing `out/previews/<device>/<locale>/preview.mp4`.

- [ ] **Step 1: Append failing test to `src/cli.test.ts`**

```ts
it("lists preview in usage", async () => {
  await run(["help"]);
  expect(USAGE).toMatch(/goldsmith preview/);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/cli.test.ts`
Expected: FAIL — usage lacks preview.

- [ ] **Step 3: Implement in `src/cli.ts`** (first Read it for the gate). Add imports for `previewDevice`, `probeVideo`, `verifyPreview`; add a USAGE line `  goldsmith preview   Encode the raw preview clip to a store-friendly video`; add a `previewDevices(cfg)` helper mirroring `frameDevices`; add a `preview` command branch; call `previewDevices(cfg)` inside `all` between frame and verify; and in `verifyDevices`, after the framed loop, probe+check any existing preview:

```ts
async function previewDevices(cfg: LoadedConfig): Promise<void> {
  for (const key of cfg.devices) {
    if (!isAndroid(key)) { console.log(`skip ${key} (iOS lands in Phase 3)`); continue; }
    for (const loc of cfg.locales) {
      const out = await previewDevice(cfg, key, loc);
      console.log(out ? `encoded preview for ${key}/${loc}` : `no preview scene for ${key}`);
    }
  }
}
```
And in `verifyDevices` (make it `async` and update its callers to `await`), per device+locale:
```ts
      const pv = join(cfg.outDir, "previews", key, loc, "preview.mp4");
      if (existsSync(pv)) {
        const info = await probeVideo(runCommand, pv);
        const issues = verifyPreview(key, info);
        if (issues.length === 0) console.log(`ok    ${key}/${loc}: preview valid`);
        else { ok = false; for (const i of issues) console.log(`FAIL  ${key}/${loc}: ${i.problem}`); }
      }
```
(Changing `verifyDevices` to async means `verify` and `all` branches `await` it and the `return (await verifyDevices(cfg)) ? 0 : 1` form is used.)

- [ ] **Step 4: Full suite + typecheck + build**

Run: `npm run test && npm run typecheck && npm run build`
Expected: all PASS, `dist/` emitted.

- [ ] **Step 5: Commit**

```bash
git add src/cli.ts src/cli.test.ts
git commit -m "feat: wire preview into the CLI; all = capture->frame->preview->verify"
```

---

### Task 6: Real integration smoke

**Files:** none (verification only).

- [ ] **Step 1: Add a preview scene + flow to the test config**

Extend `/tmp/gs/goldsmith.config.yaml` with a `preview` scene whose single segment flow (`/tmp/gs/.maestro/flows/prev.yaml`) does `launchApp` then a couple of `- swipe` / `- tapOn` steps and a short wait, so the recording has real motion and lasts a few seconds.

- [ ] **Step 2: Boot the AVD, run the full pipeline**

Run (with `adb` + pinned Maestro + system `ffmpeg` on PATH):
```
node dist/cli.js all --config /tmp/gs/goldsmith.config.yaml
```
Expected: capture (records `out/raw/android-phone/preview.mp4`) → frame → **preview** (`out/previews/android-phone/en-US/preview.mp4`) → verify all pass.

- [ ] **Step 3: Probe the output by hand to confirm**

Run: `ffprobe -of json -show_entries stream=codec_name,pix_fmt,width,height -show_entries format=duration out/previews/android-phone/en-US/preview.mp4`
Expected: `h264`, `yuv420p`, width 1080, even height, duration > 0.

- [ ] **Step 4:** Announce completion and hand off to `finishing-a-development-branch`.

---

## Self-Review

**1. Spec coverage (preview scope):**
- Encode raw preview → store-friendly H.264/yuv420p → Tasks 1–2. ✅
- Preview verification (codec/pixfmt/size/duration) → Task 3. ✅
- `doctor` ffmpeg prerequisite → Task 4. ✅
- CLI `preview` + `all` chain capture→frame→preview→verify → Task 5. ✅
- System ffmpeg (no bundled binary) → Global Constraints + Task 4. ✅

**2. Placeholder scan:** Task 5's `all`/`verify` edits are described against already-shown helper patterns (mirroring `frameDevices`/`verifyDevices` from Phase 2b) with the genuinely new code (`previewDevices`, the preview verify block) shown literally. Tasks 1–4 carry full code. No "TBD"/vague error handling.

**3. Type consistency:** `PreviewEncodeSpec`/`VideoInfo` defined in Task 1 (`ffmpeg.ts`), consumed in Tasks 2–3 and 5. `EncodeFn` in Task 2 matches `encodePreview`'s shape. `VerifyIssue` reused from `verify-raw.js`. `RunFn` reused from `maestro.js`. `specFor(...).screenshot.w` is the single source of the preview width across Tasks 2–3.

**Deferred:**
- **iOS (Phase 3):** `simctl` capture + `xcrun simctl io recordVideo`; then this encode/verify path is reused, and the 15–30s duration + `maxBytes` bounds become HARD checks for App Store upload.
- **Audio track**, bezel art, bundled font — as previously noted.
