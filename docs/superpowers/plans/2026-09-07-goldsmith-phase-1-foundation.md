# goldsmith Phase 1 — Foundation + Safety — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship the goldsmith skeleton — declarative config loading, the secret-hygiene guard, data-driven device + store-spec registries, a Maestro version/checksum check, and a working `goldsmith doctor` preflight — all unit-tested.

**Architecture:** TypeScript/Node 20+ CLI. Small single-purpose modules under `src/`, each with a focused unit-test file. Config is declarative YAML validated by Zod (no code eval). A cross-cutting `secret-guard` refuses secret-bearing paths and scans content. `doctor` composes the modules and injects tool-runners so it is testable without a real device.

**Tech Stack:** TypeScript 5.9, Node ≥20.12, `zod` (schema), `yaml` (parse), `vitest` (tests), `tsx` (dev run), `tsc` (build). External CLI: Maestro (invoked, not bundled). No proprietary binaries.

**Spec:** `docs/superpowers/specs/2026-09-07-goldsmith-design.md` (companion `.html` alongside).

## Global Constraints

- **Runtime:** Node ≥ 20.12.0. `package.json` `engines.node` set to `>=20.12.0`.
- **Dependency pinning:** every dependency uses an EXACT version (no `^`/`~`). Installs via `npm ci` against a committed `package-lock.json`.
- **No code-eval config:** config is YAML validated by Zod. No `eval`, no `jiti`, no executable config. A malformed/hostile config may only fail validation.
- **Secret hygiene:** the tool must never read or emit these paths — `*.jks`, `*.keystore`, `keystore.properties`, `signing.properties`, `local.properties`, `google-services*.json`, `.env`, `.env.*` (except `.env.example`), `*.pem`, anything under `~/.ssh` or `~/.aws`. Every config path is checked before use.
- **No literal secrets in source:** even test fixtures must not embed a literal key or PEM header (they trip secret scanners). Build such test inputs by string concatenation at runtime.
- **Maestro invocation:** always set `MAESTRO_CLI_NO_ANALYTICS=1` and `MAESTRO_CLI_ANALYSIS_NOTIFICATION_DISABLED=true` in the child environment (spike finding: Maestro phones home by default). Pinned Maestro version for Phase 1: **`2.10.0`**.
- **Attribution:** `NOTICE` credits goldie (MIT — architecture) and Maestro (Apache-2.0 — engine, invoked not redistributed). No goldie/argent source is copied.
- **Naming:** binary/command name is `goldsmith`.

---

### Task 1: Project scaffold + tooling

**Files:**
- Create: `package.json`, `tsconfig.json`, `vitest.config.ts`
- Create: `src/version.ts`
- Test: `src/version.test.ts`

**Interfaces:**
- Consumes: nothing.
- Produces: `PACKAGE_VERSION: string` (read from `package.json`), `NODE_MIN = "20.12.0"`.

- [ ] **Step 1: Write `package.json`** (exact pins; scripts for test/build/dev)

```json
{
  "name": "goldsmith",
  "version": "0.0.1",
  "description": "Open, secure App Store & Google Play screenshot and preview generator.",
  "type": "module",
  "bin": { "goldsmith": "dist/cli.js" },
  "engines": { "node": ">=20.12.0" },
  "scripts": {
    "test": "vitest run",
    "test:watch": "vitest",
    "build": "tsc -p tsconfig.json",
    "dev": "tsx src/cli.ts",
    "typecheck": "tsc --noEmit"
  },
  "dependencies": {
    "yaml": "2.5.1",
    "zod": "3.23.8"
  },
  "devDependencies": {
    "@types/node": "20.14.15",
    "tsx": "4.19.1",
    "typescript": "5.9.3",
    "vitest": "2.1.1"
  }
}
```

Also set the license field to `MIT` after the `LICENSE` file lands in Task 9 (kept out here to avoid an unused field before the file exists).

- [ ] **Step 2: Write `tsconfig.json`**

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "Bundler",
    "outDir": "dist",
    "rootDir": "src",
    "strict": true,
    "esModuleInterop": true,
    "skipLibCheck": true,
    "resolveJsonModule": true,
    "declaration": false,
    "sourceMap": true
  },
  "include": ["src"],
  "exclude": ["**/*.test.ts"]
}
```

- [ ] **Step 3: Write `vitest.config.ts`**

```ts
import { defineConfig } from "vitest/config";
export default defineConfig({ test: { environment: "node", include: ["src/**/*.test.ts"] } });
```

- [ ] **Step 4: Install with a locked tree**

Run: `npm install` (generates `package-lock.json`), then verify `npm ci` succeeds.
Expected: `node_modules/` populated, lockfile created.

- [ ] **Step 5: Write the failing test `src/version.test.ts`**

```ts
import { describe, it, expect } from "vitest";
import { PACKAGE_VERSION, NODE_MIN } from "./version.ts";

describe("version", () => {
  it("exposes the package version as a dotted string", () => {
    expect(PACKAGE_VERSION).toMatch(/^\d+\.\d+\.\d+/);
  });
  it("declares the node floor", () => {
    expect(NODE_MIN).toBe("20.12.0");
  });
});
```

- [ ] **Step 6: Run test to verify it fails**

Run: `npx vitest run src/version.test.ts`
Expected: FAIL — cannot resolve `./version.ts`.

- [ ] **Step 7: Implement `src/version.ts`**

```ts
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

export const NODE_MIN = "20.12.0";

function readVersion(): string {
  const pkg = new URL("../package.json", import.meta.url);
  return JSON.parse(readFileSync(fileURLToPath(pkg), "utf8")).version as string;
}

export const PACKAGE_VERSION = readVersion();
```

- [ ] **Step 8: Run test to verify it passes**

Run: `npx vitest run src/version.test.ts`
Expected: PASS.

- [ ] **Step 9: Commit**

```bash
git add package.json package-lock.json tsconfig.json vitest.config.ts src/version.ts src/version.test.ts
git commit -m "feat: project scaffold, pinned deps, version module"
```

---

### Task 2: Secret guard (the cross-cutting safety module)

**Files:**
- Create: `src/security/secret-guard.ts`
- Test: `src/security/secret-guard.test.ts`

**Interfaces:**
- Consumes: nothing.
- Produces:
  - `class SecretPathError extends Error` (has `.path: string`)
  - `isDeniedPath(p: string): boolean`
  - `assertSafePath(p: string): void` — throws `SecretPathError` when denied
  - `interface SecretFinding { where: string; detail: string }`
  - `scanContent(text: string, where: string): SecretFinding[]`

- [ ] **Step 1: Write the failing test `src/security/secret-guard.test.ts`**

Note: the PEM and AWS-key inputs are assembled by concatenation so no literal secret string sits in the source (per Global Constraints).

```ts
import { describe, it, expect } from "vitest";
import { isDeniedPath, assertSafePath, SecretPathError, scanContent } from "./secret-guard.ts";

describe("isDeniedPath", () => {
  it.each([
    "/app/release.keystore", "/app/app.jks", "/x/keystore.properties",
    "/x/signing.properties", "/x/local.properties", "/x/google-services.json",
    "/x/google-services-prod.json", "/x/.env", "/x/.env.production", "/x/server.pem",
    "/Users/me/.ssh/id_rsa", "/Users/me/.aws/credentials",
  ])("denies %s", (p) => expect(isDeniedPath(p)).toBe(true));

  it.each([
    "/x/app-release.apk", "/x/goldsmith.config.yaml", "/x/.env.example",
    "/x/bezel/pixel.png", "/x/flows/home.yaml",
  ])("allows %s", (p) => expect(isDeniedPath(p)).toBe(false));
});

describe("assertSafePath", () => {
  it("throws SecretPathError on a denied path", () => {
    expect(() => assertSafePath("/x/local.properties")).toThrow(SecretPathError);
  });
  it("is silent on a safe path", () => {
    expect(() => assertSafePath("/x/app-release.apk")).not.toThrow();
  });
});

describe("scanContent", () => {
  it("flags a PEM private key block", () => {
    const pem = "x\n-----BEGIN RSA PRIVATE " + "KEY-----\nabc";
    const f = scanContent(pem, "cfg");
    expect(f.length).toBeGreaterThan(0);
    expect(f[0].where).toBe("cfg");
  });
  it("flags an AWS access key id", () => {
    const key = "AKIA" + "IOSFODNN7EXAMPLE";
    expect(scanContent(`id=${key}`, "cfg").length).toBeGreaterThan(0);
  });
  it("passes clean content", () => {
    expect(scanContent("headline: Track your water", "cfg")).toEqual([]);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/security/secret-guard.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement `src/security/secret-guard.ts`**

The PEM detector is built with `new RegExp` from a concatenated string so the source file contains no literal PEM header.

```ts
import { basename } from "node:path";

export class SecretPathError extends Error {
  constructor(public path: string) {
    super(`Refusing to touch a secret-bearing path: ${path}`);
    this.name = "SecretPathError";
  }
}

const DENIED_BASENAME = [/\.jks$/i, /\.keystore$/i, /\.pem$/i,
  /^keystore\.properties$/i, /^signing\.properties$/i, /^local\.properties$/i,
  /^google-services.*\.json$/i];

const DENIED_ENV = (b: string) => /^\.env(\..+)?$/i.test(b) && b.toLowerCase() !== ".env.example";
const DENIED_DIR = [/(^|\/)\.ssh(\/|$)/i, /(^|\/)\.aws(\/|$)/i];

export function isDeniedPath(p: string): boolean {
  const b = basename(p);
  if (DENIED_BASENAME.some((r) => r.test(b))) return true;
  if (DENIED_ENV(b)) return true;
  if (DENIED_DIR.some((r) => r.test(p))) return true;
  return false;
}

export function assertSafePath(p: string): void {
  if (isDeniedPath(p)) throw new SecretPathError(p);
}

export interface SecretFinding { where: string; detail: string }

const PEM_RE = new RegExp("-----BEGIN (?:RSA |EC |OPENSSH |DSA |PGP )?PRIVATE " + "KEY-----");
const CONTENT_PATTERNS: Array<[RegExp, string]> = [
  [PEM_RE, "PEM private key block"],
  [/\bAKIA[0-9A-Z]{16}\b/, "AWS access key id"],
  [/\bAIza[0-9A-Za-z\-_]{35}\b/, "Google API key"],
  [/\bghp_[0-9A-Za-z]{36}\b/, "GitHub token"],
];

export function scanContent(text: string, where: string): SecretFinding[] {
  const out: SecretFinding[] = [];
  for (const [re, detail] of CONTENT_PATTERNS) if (re.test(text)) out.push({ where, detail });
  return out;
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/security/secret-guard.test.ts`
Expected: PASS (all cases).

- [ ] **Step 5: Commit**

```bash
git add src/security/secret-guard.ts src/security/secret-guard.test.ts
git commit -m "feat: secret guard — path denylist + content scanner"
```

---

### Task 3: Device registry (data-driven)

**Files:**
- Create: `src/registry/devices.json`, `src/registry/devices.ts`
- Test: `src/registry/devices.test.ts`

**Interfaces:**
- Consumes: nothing.
- Produces:
  - `type Platform = "ios" | "android"`
  - `type DeviceClass = "phone" | "tablet"`
  - `interface DeviceSpec { key: string; platform: Platform; class: DeviceClass; label: string; simulatorName?: string; avdDeviceNames?: string[]; native: { w: number; h: number } | null; screenshot: { w: number; h: number }; bezel: string }`
  - `getDevice(key: string): DeviceSpec` (throws `Error` on unknown key)
  - `listDevices(): DeviceSpec[]`
  - `KNOWN_DEVICE_KEYS: string[]`

- [ ] **Step 1: Write `src/registry/devices.json`** (Phase-1 seed; values marked provisional get confirmed in Phases 2–3)

```json
{
  "android-phone": { "platform": "android", "class": "phone", "label": "Play phone",
    "avdDeviceNames": ["pixel_10_pro", "pixel_9_pro"], "native": null,
    "screenshot": { "w": 1080, "h": 1920 }, "bezel": "assets/bezel/pixel-10-pro.webp" },
  "android-tablet-10": { "platform": "android", "class": "tablet", "label": "Play 10-inch tablet",
    "avdDeviceNames": ["pixel_tablet"], "native": null,
    "screenshot": { "w": 1600, "h": 2560 }, "bezel": "assets/bezel/pixel-tablet.webp" },
  "iphone-6.9": { "platform": "ios", "class": "phone", "label": "iPhone 6.9\"",
    "simulatorName": "iPhone 17 Pro Max", "native": { "w": 1320, "h": 2868 },
    "screenshot": { "w": 1320, "h": 2868 }, "bezel": "assets/bezel/iphone-17-pro.png" },
  "ipad-13": { "platform": "ios", "class": "tablet", "label": "iPad 13\"",
    "simulatorName": "iPad Pro 13-inch (M4)", "native": { "w": 2064, "h": 2752 },
    "screenshot": { "w": 2064, "h": 2752 }, "bezel": "assets/bezel/ipad-pro-13.png" }
}
```

- [ ] **Step 2: Write the failing test `src/registry/devices.test.ts`**

```ts
import { describe, it, expect } from "vitest";
import { getDevice, listDevices, KNOWN_DEVICE_KEYS } from "./devices.ts";

describe("device registry", () => {
  it("lists at least one phone and one tablet per platform", () => {
    const all = listDevices();
    expect(all.some((d) => d.platform === "android" && d.class === "phone")).toBe(true);
    expect(all.some((d) => d.platform === "android" && d.class === "tablet")).toBe(true);
    expect(all.some((d) => d.platform === "ios" && d.class === "tablet")).toBe(true);
  });
  it("resolves a known device and carries its key", () => {
    expect(getDevice("android-phone").key).toBe("android-phone");
  });
  it("every device has a positive screenshot size", () => {
    for (const d of listDevices()) {
      expect(d.screenshot.w).toBeGreaterThan(0);
      expect(d.screenshot.h).toBeGreaterThan(0);
    }
  });
  it("throws on an unknown key", () => {
    expect(() => getDevice("nope")).toThrow();
  });
  it("exposes KNOWN_DEVICE_KEYS matching the table", () => {
    expect(KNOWN_DEVICE_KEYS).toContain("iphone-6.9");
  });
});
```

- [ ] **Step 3: Run test to verify it fails**

Run: `npx vitest run src/registry/devices.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 4: Implement `src/registry/devices.ts`**

```ts
import table from "./devices.json" with { type: "json" };

export type Platform = "ios" | "android";
export type DeviceClass = "phone" | "tablet";

export interface DeviceSpec {
  key: string;
  platform: Platform;
  class: DeviceClass;
  label: string;
  simulatorName?: string;
  avdDeviceNames?: string[];
  native: { w: number; h: number } | null;
  screenshot: { w: number; h: number };
  bezel: string;
}

const DEVICES: Record<string, DeviceSpec> = Object.fromEntries(
  Object.entries(table as Record<string, Omit<DeviceSpec, "key">>).map(
    ([key, v]) => [key, { key, ...v }],
  ),
);

export const KNOWN_DEVICE_KEYS = Object.keys(DEVICES);

export function getDevice(key: string): DeviceSpec {
  const d = DEVICES[key];
  if (!d) throw new Error(`Unknown device key "${key}". Known: ${KNOWN_DEVICE_KEYS.join(", ")}`);
  return d;
}

export function listDevices(): DeviceSpec[] {
  return Object.values(DEVICES);
}
```

- [ ] **Step 5: Run test to verify it passes**

Run: `npx vitest run src/registry/devices.test.ts`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add src/registry/devices.json src/registry/devices.ts src/registry/devices.test.ts
git commit -m "feat: data-driven device registry (phone + tablet, iOS + Android)"
```

---

### Task 4: Store-spec registry (data-driven)

**Files:**
- Create: `src/specs/stores.json`, `src/specs/stores.ts`
- Test: `src/specs/stores.test.ts`

**Interfaces:**
- Consumes: `getDevice`, `DeviceSpec`, `Platform` from `src/registry/devices.ts`.
- Produces:
  - `type Store = "appstore" | "play"`
  - `interface PreviewSpec { fps: number; minSeconds: number; maxSeconds: number; videoBitrate: string; maxBytes: number; pixelFormat: string }`
  - `interface StoreSpec { store: Store; screenshot: { w: number; h: number }; allowAlpha: boolean; preview: PreviewSpec | null }`
  - `specFor(deviceKey: string): StoreSpec`

- [ ] **Step 1: Write `src/specs/stores.json`** (numbers verified 2026-08-24 against Apple App Store Connect + Play Console; re-checkable. `maxBytes: 0` means "no upload-size limit enforced" — Play takes no video upload.)

```json
{
  "appstore": {
    "allowAlpha": false,
    "preview": { "fps": 30, "minSeconds": 15, "maxSeconds": 30,
      "videoBitrate": "11M", "maxBytes": 524288000, "pixelFormat": "yuv420p" }
  },
  "play": {
    "allowAlpha": false,
    "preview": { "fps": 30, "minSeconds": 15, "maxSeconds": 30,
      "videoBitrate": "11M", "maxBytes": 0, "pixelFormat": "yuv420p" }
  }
}
```

- [ ] **Step 2: Write the failing test `src/specs/stores.test.ts`**

```ts
import { describe, it, expect } from "vitest";
import { specFor } from "./stores.ts";

describe("store specs", () => {
  it("maps android devices to the Play store, no alpha", () => {
    const s = specFor("android-phone");
    expect(s.store).toBe("play");
    expect(s.allowAlpha).toBe(false);
  });
  it("maps ios devices to the App Store with a bounded preview", () => {
    const s = specFor("iphone-6.9");
    expect(s.store).toBe("appstore");
    expect(s.preview?.maxBytes).toBe(524288000);
  });
  it("carries the device's screenshot size", () => {
    expect(specFor("iphone-6.9").screenshot).toEqual({ w: 1320, h: 2868 });
  });
  it("throws on an unknown device", () => {
    expect(() => specFor("nope")).toThrow();
  });
});
```

- [ ] **Step 3: Run test to verify it fails**

Run: `npx vitest run src/specs/stores.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 4: Implement `src/specs/stores.ts`**

```ts
import table from "./stores.json" with { type: "json" };
import { getDevice } from "../registry/devices.ts";

export type Store = "appstore" | "play";

export interface PreviewSpec {
  fps: number; minSeconds: number; maxSeconds: number;
  videoBitrate: string; maxBytes: number; pixelFormat: string;
}
export interface StoreSpec {
  store: Store;
  screenshot: { w: number; h: number };
  allowAlpha: boolean;
  preview: PreviewSpec | null;
}

type StoreTable = Record<Store, { allowAlpha: boolean; preview: PreviewSpec | null }>;
const STORES = table as StoreTable;

export function specFor(deviceKey: string): StoreSpec {
  const device = getDevice(deviceKey);
  const store: Store = device.platform === "ios" ? "appstore" : "play";
  const base = STORES[store];
  return { store, screenshot: { w: device.screenshot.w, h: device.screenshot.h },
    allowAlpha: base.allowAlpha, preview: base.preview };
}
```

- [ ] **Step 5: Run test to verify it passes**

Run: `npx vitest run src/specs/stores.test.ts`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add src/specs/stores.json src/specs/stores.ts src/specs/stores.test.ts
git commit -m "feat: data-driven store-spec registry (App Store + Play)"
```

---

### Task 5: Config schema + loader (declarative YAML)

**Files:**
- Create: `src/config/schema.ts`, `src/config/load.ts`
- Create: `goldsmith.config.example.yaml`
- Test: `src/config/load.test.ts`
- Test fixtures: `src/config/__fixtures__/valid.yaml`, `src/config/__fixtures__/bad-device.yaml`

**Interfaces:**
- Consumes: `KNOWN_DEVICE_KEYS` from `src/registry/devices.ts`; `assertSafePath`, `scanContent`, `SecretPathError` from `src/security/secret-guard.ts`.
- Produces:
  - `interface LoadedConfig` (the parsed config plus `configPath`, `root`, resolved `flowsDir`, resolved `outDir`, and resolved app paths)
  - `loadConfig(path: string, opts?: { overrideAppPath?: string }): LoadedConfig` (throws `Error` with a readable message on any validation or secret-guard failure)
  - `type Scene` (`{ kind: "screenshot"; id: string; flow: string; headline?: Record<string,string>; subhead?: Record<string,string> } | { kind: "preview"; id: string; segments: { id: string; flow: string; holdSeconds?: number }[] }`)

- [ ] **Step 1: Write `src/config/schema.ts`**

```ts
import { z } from "zod";
import { KNOWN_DEVICE_KEYS } from "../registry/devices.ts";

const localized = z.record(z.string(), z.string());

const screenshotScene = z.object({
  kind: z.literal("screenshot"),
  id: z.string().min(1),
  flow: z.string().min(1),
  headline: localized.optional(),
  subhead: localized.optional(),
});
const previewScene = z.object({
  kind: z.literal("preview"),
  id: z.string().min(1),
  segments: z.array(z.object({
    id: z.string().min(1), flow: z.string().min(1), holdSeconds: z.number().positive().optional(),
  })).min(1),
});

export const ConfigSchema = z.object({
  devices: z.array(z.enum(KNOWN_DEVICE_KEYS as [string, ...string[]])).min(1),
  locales: z.array(z.string().min(2)).min(1),
  appearance: z.enum(["light", "dark"]).default("light"),
  flowsDir: z.string().default(".maestro/flows"),
  outDir: z.string().default("out"),
  android: z.object({ appPath: z.string().min(1), applicationId: z.string().min(1) }).optional(),
  ios: z.object({ appPath: z.string().min(1), bundleId: z.string().min(1) }).optional(),
  scenes: z.array(z.union([screenshotScene, previewScene])).min(1),
}).strict();

export type RawConfig = z.infer<typeof ConfigSchema>;
export type Scene = RawConfig["scenes"][number];
```

- [ ] **Step 2: Write the fixtures**

`src/config/__fixtures__/valid.yaml`:
```yaml
devices: [android-phone]
locales: [en-US]
appearance: light
android:
  appPath: ./app-release.apk
  applicationId: com.example.app
scenes:
  - kind: screenshot
    id: home
    flow: home
```

`src/config/__fixtures__/bad-device.yaml`:
```yaml
devices: [not-a-device]
locales: [en-US]
scenes:
  - kind: screenshot
    id: home
    flow: home
```

- [ ] **Step 3: Write the failing test `src/config/load.test.ts`**

```ts
import { describe, it, expect } from "vitest";
import { fileURLToPath } from "node:url";
import { loadConfig } from "./load.ts";

const fx = (n: string) => fileURLToPath(new URL(`./__fixtures__/${n}`, import.meta.url));

describe("loadConfig", () => {
  it("loads a valid config and resolves paths against the file", () => {
    const c = loadConfig(fx("valid.yaml"));
    expect(c.devices).toEqual(["android-phone"]);
    expect(c.root.endsWith("__fixtures__")).toBe(true);
    expect(c.android?.appPath.endsWith("app-release.apk")).toBe(true);
    expect(c.flowsDir.endsWith(".maestro/flows")).toBe(true);
  });
  it("rejects an unknown device key with a readable error", () => {
    expect(() => loadConfig(fx("bad-device.yaml"))).toThrow(/device/i);
  });
  it("rejects a config whose app path resolves to a secret file", () => {
    expect(() => loadConfig(fx("valid.yaml"), { overrideAppPath: "local.properties" }))
      .toThrow(/secret/i);
  });
});
```

- [ ] **Step 4: Run test to verify it fails**

Run: `npx vitest run src/config/load.test.ts`
Expected: FAIL — `loadConfig` not found.

- [ ] **Step 5: Implement `src/config/load.ts`**

```ts
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { parse } from "yaml";
import { ConfigSchema, type Scene } from "./schema.ts";
import { assertSafePath, scanContent, SecretPathError } from "../security/secret-guard.ts";

export interface LoadedConfig {
  configPath: string;
  root: string;
  devices: string[];
  locales: string[];
  appearance: "light" | "dark";
  flowsDir: string;
  outDir: string;
  android?: { appPath: string; applicationId: string };
  ios?: { appPath: string; bundleId: string };
  scenes: Scene[];
}

export function loadConfig(path: string, opts: { overrideAppPath?: string } = {}): LoadedConfig {
  const configPath = resolve(path);
  assertSafePath(configPath);
  const text = readFileSync(configPath, "utf8");
  const contentHits = scanContent(text, configPath);
  if (contentHits.length) throw new Error(`Config appears to contain a secret: ${contentHits[0].detail}`);

  let parsed: unknown;
  try { parsed = parse(text); } catch (e) { throw new Error(`Config is not valid YAML: ${(e as Error).message}`); }

  const r = ConfigSchema.safeParse(parsed);
  if (!r.success) throw new Error(`Config validation failed: ${r.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}`);
  const cfg = r.data;

  const root = dirname(configPath);
  const resolveSafe = (p: string) => { const abs = resolve(root, p); assertSafePath(abs); return abs; };

  try {
    const android = cfg.android
      ? { ...cfg.android, appPath: resolveSafe(opts.overrideAppPath ?? cfg.android.appPath) }
      : undefined;
    const ios = cfg.ios ? { ...cfg.ios, appPath: resolveSafe(cfg.ios.appPath) } : undefined;
    return {
      configPath, root,
      devices: cfg.devices, locales: cfg.locales, appearance: cfg.appearance,
      flowsDir: resolve(root, cfg.flowsDir), outDir: resolve(root, cfg.outDir),
      android, ios, scenes: cfg.scenes,
    };
  } catch (e) {
    if (e instanceof SecretPathError) throw new Error(`Refusing a secret-bearing path in config: ${e.path}`);
    throw e;
  }
}
```

- [ ] **Step 6: Run test to verify it passes**

Run: `npx vitest run src/config/load.test.ts`
Expected: PASS.

- [ ] **Step 7: Write `goldsmith.config.example.yaml`** (documentation-quality template)

```yaml
# goldsmith config — declarative, non-executable. Paths resolve against this file.
devices: [android-phone, android-tablet-10, iphone-6.9, ipad-13]
locales: [en-US]
appearance: light

flowsDir: .maestro/flows      # Maestro YAML flows live here
outDir: out

android:
  appPath: ./app/build/outputs/apk/prod/release/app-prod-release.apk
  applicationId: com.example.app
ios:
  appPath: ~/Library/Developer/Xcode/DerivedData/App-xxxx/Build/Products/Release-iphonesimulator/App.app
  bundleId: com.example.app

scenes:
  - kind: screenshot
    id: home
    flow: home                 # -> flowsDir/home.yaml
    headline: { en-US: "Benefit-led headline" }
    subhead:   { en-US: "One short supporting sentence." }
  - kind: preview
    id: preview
    segments:
      - { id: open, flow: preview-01-open }
      - { id: act,  flow: preview-02-act, holdSeconds: 2 }
```

- [ ] **Step 8: Commit**

```bash
git add src/config/ goldsmith.config.example.yaml
git commit -m "feat: declarative YAML config schema + loader with secret guarding"
```

---

### Task 6: exec util + Maestro engine check

**Files:**
- Create: `src/util/exec.ts`, `src/engine/maestro.ts`
- Test: `src/engine/maestro.test.ts`

**Interfaces:**
- Consumes: nothing (Node `child_process`).
- Produces:
  - `interface ExecResult { code: number; stdout: string; stderr: string }`
  - `runCommand(cmd: string, args: string[], opts?: { env?: Record<string,string> }): Promise<ExecResult>`
  - `MAESTRO_PINNED_VERSION = "2.10.0"`
  - `MAESTRO_SAFE_ENV = { MAESTRO_CLI_NO_ANALYTICS: "1", MAESTRO_CLI_ANALYSIS_NOTIFICATION_DISABLED: "true" }`
  - `type RunFn = (cmd: string, args: string[], opts?: { env?: Record<string,string> }) => Promise<ExecResult>`
  - `parseMaestroVersion(stdout: string): string | null`
  - `checkMaestro(run: RunFn, bin?: string): Promise<{ ok: boolean; version: string | null; pinned: string; matches: boolean }>`

- [ ] **Step 1: Implement `src/util/exec.ts`** (no test of its own; exercised via injected fakes elsewhere)

```ts
import { spawn } from "node:child_process";

export interface ExecResult { code: number; stdout: string; stderr: string }

export function runCommand(
  cmd: string, args: string[], opts: { env?: Record<string, string> } = {},
): Promise<ExecResult> {
  return new Promise((resolvePromise) => {
    const child = spawn(cmd, args, { env: { ...process.env, ...opts.env } });
    let stdout = "", stderr = "";
    child.stdout.on("data", (d) => (stdout += d));
    child.stderr.on("data", (d) => (stderr += d));
    child.on("error", (e) => resolvePromise({ code: 127, stdout, stderr: String(e) }));
    child.on("close", (code) => resolvePromise({ code: code ?? 0, stdout, stderr }));
  });
}
```

- [ ] **Step 2: Write the failing test `src/engine/maestro.test.ts`**

```ts
import { describe, it, expect } from "vitest";
import { parseMaestroVersion, checkMaestro, MAESTRO_PINNED_VERSION, MAESTRO_SAFE_ENV } from "./maestro.ts";
import type { ExecResult } from "../util/exec.ts";

const fakeRun = (out: string, code = 0) =>
  async (): Promise<ExecResult> => ({ code, stdout: out, stderr: "" });

describe("maestro engine", () => {
  it("parses the version out of noisy stdout", () => {
    expect(parseMaestroVersion("banner...\n2.10.0\n")).toBe("2.10.0");
  });
  it("returns null when no version line is present", () => {
    expect(parseMaestroVersion("no version here")).toBeNull();
  });
  it("reports a match when the installed version equals the pin", async () => {
    const r = await checkMaestro(fakeRun("2.10.0"));
    expect(r.ok).toBe(true);
    expect(r.matches).toBe(true);
    expect(r.pinned).toBe(MAESTRO_PINNED_VERSION);
  });
  it("reports a mismatch when versions differ", async () => {
    const r = await checkMaestro(fakeRun("2.9.0"));
    expect(r.matches).toBe(false);
  });
  it("reports not-ok when maestro is absent (code 127)", async () => {
    const r = await checkMaestro(fakeRun("", 127));
    expect(r.ok).toBe(false);
  });
  it("exposes the analytics-off env", () => {
    expect(MAESTRO_SAFE_ENV.MAESTRO_CLI_NO_ANALYTICS).toBe("1");
  });
});
```

- [ ] **Step 3: Run test to verify it fails**

Run: `npx vitest run src/engine/maestro.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 4: Implement `src/engine/maestro.ts`**

```ts
import type { ExecResult } from "../util/exec.ts";

export const MAESTRO_PINNED_VERSION = "2.10.0";
export const MAESTRO_SAFE_ENV = {
  MAESTRO_CLI_NO_ANALYTICS: "1",
  MAESTRO_CLI_ANALYSIS_NOTIFICATION_DISABLED: "true",
} as const;

export type RunFn = (
  cmd: string, args: string[], opts?: { env?: Record<string, string> },
) => Promise<ExecResult>;

export function parseMaestroVersion(stdout: string): string | null {
  const m = stdout.match(/^\s*(\d+\.\d+\.\d+)\s*$/m);
  return m ? m[1] : null;
}

export async function checkMaestro(run: RunFn, bin = "maestro") {
  const res = await run(bin, ["--version"], { env: { ...MAESTRO_SAFE_ENV } });
  const version = parseMaestroVersion(res.stdout);
  const ok = res.code === 0 && version !== null;
  return { ok, version, pinned: MAESTRO_PINNED_VERSION, matches: version === MAESTRO_PINNED_VERSION };
}
```

- [ ] **Step 5: Run test to verify it passes**

Run: `npx vitest run src/engine/maestro.test.ts`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add src/util/exec.ts src/engine/maestro.ts src/engine/maestro.test.ts
git commit -m "feat: exec util + pinned Maestro version check (analytics disabled)"
```

---

### Task 7: doctor (preflight, injectable)

**Files:**
- Create: `src/doctor.ts`
- Test: `src/doctor.test.ts`

**Interfaces:**
- Consumes: `LoadedConfig` from `src/config/load.ts`; `checkMaestro`, `RunFn` from `src/engine/maestro.ts`; `NODE_MIN` from `src/version.ts`.
- Produces:
  - `interface DoctorCheck { name: string; ok: boolean; detail: string }`
  - `interface DoctorReport { ok: boolean; checks: DoctorCheck[] }`
  - `interface DoctorEnv { run: RunFn; exists: (p: string) => boolean; nodeVersion: string }`
  - `doctor(cfg: LoadedConfig, env: DoctorEnv): Promise<DoctorReport>`
  - `flowFileFor(cfg: LoadedConfig, flow: string): string`

- [ ] **Step 1: Write the failing test `src/doctor.test.ts`**

```ts
import { describe, it, expect } from "vitest";
import { doctor, flowFileFor } from "./doctor.ts";
import type { LoadedConfig } from "./config/load.ts";
import type { ExecResult } from "./util/exec.ts";

const cfg: LoadedConfig = {
  configPath: "/app/goldsmith.config.yaml", root: "/app",
  devices: ["android-phone"], locales: ["en-US"], appearance: "light",
  flowsDir: "/app/.maestro/flows", outDir: "/app/out",
  android: { appPath: "/app/app-release.apk", applicationId: "com.example.app" },
  scenes: [{ kind: "screenshot", id: "home", flow: "home" }],
};
const okRun = async (): Promise<ExecResult> => ({ code: 0, stdout: "2.10.0", stderr: "" });

describe("doctor", () => {
  it("computes the flow file path under flowsDir", () => {
    expect(flowFileFor(cfg, "home")).toBe("/app/.maestro/flows/home.yaml");
  });
  it("passes when node, maestro, flows and app are all present", async () => {
    const r = await doctor(cfg, { run: okRun, exists: () => true, nodeVersion: "20.12.0" });
    expect(r.ok).toBe(true);
  });
  it("fails when a referenced flow file is missing", async () => {
    const r = await doctor(cfg, { run: okRun, exists: (p) => !p.endsWith("home.yaml"), nodeVersion: "20.12.0" });
    expect(r.ok).toBe(false);
    expect(r.checks.find((c) => c.name.includes("flow"))?.ok).toBe(false);
  });
  it("fails when the node version is below the floor", async () => {
    const r = await doctor(cfg, { run: okRun, exists: () => true, nodeVersion: "18.0.0" });
    expect(r.ok).toBe(false);
  });
  it("fails when maestro is the wrong version", async () => {
    const wrong = async (): Promise<ExecResult> => ({ code: 0, stdout: "2.9.0", stderr: "" });
    const r = await doctor(cfg, { run: wrong, exists: () => true, nodeVersion: "20.12.0" });
    expect(r.checks.find((c) => c.name.toLowerCase().includes("maestro"))?.ok).toBe(false);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/doctor.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement `src/doctor.ts`**

```ts
import { join } from "node:path";
import type { LoadedConfig } from "./config/load.ts";
import { checkMaestro, type RunFn } from "./engine/maestro.ts";
import { NODE_MIN } from "./version.ts";

export interface DoctorCheck { name: string; ok: boolean; detail: string }
export interface DoctorReport { ok: boolean; checks: DoctorCheck[] }
export interface DoctorEnv { run: RunFn; exists: (p: string) => boolean; nodeVersion: string }

export function flowFileFor(cfg: LoadedConfig, flow: string): string {
  return join(cfg.flowsDir, `${flow}.yaml`);
}

function cmp(a: string, b: string): number {
  const pa = a.split(".").map(Number), pb = b.split(".").map(Number);
  for (let i = 0; i < 3; i++) { const d = (pa[i] ?? 0) - (pb[i] ?? 0); if (d) return d; }
  return 0;
}

function flowsOf(cfg: LoadedConfig): string[] {
  const names: string[] = [];
  for (const s of cfg.scenes) {
    if (s.kind === "screenshot") names.push(s.flow);
    else for (const seg of s.segments) names.push(seg.flow);
  }
  return names;
}

export async function doctor(cfg: LoadedConfig, env: DoctorEnv): Promise<DoctorReport> {
  const checks: DoctorCheck[] = [];

  const nodeOk = cmp(env.nodeVersion, NODE_MIN) >= 0;
  checks.push({ name: "node version", ok: nodeOk, detail: `${env.nodeVersion} (need >= ${NODE_MIN})` });

  const m = await checkMaestro(env.run);
  checks.push({ name: "maestro version", ok: m.ok && m.matches,
    detail: m.version ? `${m.version} (pinned ${m.pinned})` : "maestro not found" });

  for (const flow of flowsOf(cfg)) {
    const f = flowFileFor(cfg, flow);
    checks.push({ name: `flow ${flow}`, ok: env.exists(f), detail: f });
  }

  if (cfg.android) checks.push({ name: "android app", ok: env.exists(cfg.android.appPath), detail: cfg.android.appPath });
  if (cfg.ios) checks.push({ name: "ios app", ok: env.exists(cfg.ios.appPath), detail: cfg.ios.appPath });

  return { ok: checks.every((c) => c.ok), checks };
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/doctor.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/doctor.ts src/doctor.test.ts
git commit -m "feat: doctor preflight (node/maestro/flows/app), injectable for tests"
```

---

### Task 8: CLI entry (doctor / version / help)

**Files:**
- Create: `src/cli.ts`
- Test: `src/cli.test.ts`

**Interfaces:**
- Consumes: `PACKAGE_VERSION` from `src/version.ts`; `loadConfig` from `src/config/load.ts`; `doctor` from `src/doctor.ts`; `runCommand` from `src/util/exec.ts`; `existsSync` from `node:fs`.
- Produces:
  - `USAGE: string`
  - `run(argv: string[]): Promise<number>` — pure dispatcher returning an exit code; does not call `process.exit`.

- [ ] **Step 1: Write the failing test `src/cli.test.ts`**

```ts
import { describe, it, expect } from "vitest";
import { run, USAGE } from "./cli.ts";

describe("cli dispatch", () => {
  it("prints usage and returns 0 for help", async () => {
    expect(await run(["help"])).toBe(0);
    expect(USAGE).toMatch(/goldsmith doctor/);
  });
  it("returns 0 for version", async () => {
    expect(await run(["version"])).toBe(0);
  });
  it("returns 1 for an unknown command", async () => {
    expect(await run(["frobnicate"])).toBe(1);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/cli.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement `src/cli.ts`**

```ts
#!/usr/bin/env node
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { PACKAGE_VERSION } from "./version.ts";
import { loadConfig } from "./config/load.ts";
import { doctor } from "./doctor.ts";
import { runCommand } from "./util/exec.ts";

export const USAGE = `
goldsmith - open, secure App Store & Play screenshots and previews

  goldsmith doctor    Preflight: toolchain, pinned Maestro, devices, flows, secrets
  goldsmith version   Print the version
  goldsmith help      Show this help

Options
  --config <path>     Config file (default ./goldsmith.config.yaml)
`;

function opt(argv: string[], name: string): string | undefined {
  const i = argv.indexOf(`--${name}`);
  return i === -1 ? undefined : argv[i + 1];
}

export async function run(argv: string[]): Promise<number> {
  const command = argv[0];
  if (!command || command === "help" || command === "--help") { console.log(USAGE); return 0; }
  if (command === "version" || command === "-v" || command === "--version") { console.log(PACKAGE_VERSION); return 0; }

  if (command === "doctor") {
    const path = resolve(process.cwd(), opt(argv, "config") ?? "goldsmith.config.yaml");
    const cfg = loadConfig(path);
    const report = await doctor(cfg, { run: runCommand, exists: existsSync, nodeVersion: process.versions.node });
    for (const c of report.checks) console.log(`${c.ok ? "ok  " : "FAIL"}  ${c.name}: ${c.detail}`);
    console.log(report.ok ? "\ndoctor: all checks passed" : "\ndoctor: some checks failed");
    return report.ok ? 0 : 1;
  }

  console.error(`Unknown command "${command}"\n${USAGE}`);
  return 1;
}
```

- [ ] **Step 4: Add the executable tail** (only runs when invoked directly, so tests can import `run` without side effects)

Append to `src/cli.ts`:
```ts
const invokedDirectly = process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href;
if (invokedDirectly) {
  run(process.argv.slice(2)).then((code) => process.exit(code)).catch((err) => {
    console.error(`\n${err instanceof Error ? err.message : err}\n`);
    process.exit(1);
  });
}
```

- [ ] **Step 5: Run test to verify it passes**

Run: `npx vitest run src/cli.test.ts`
Expected: PASS.

- [ ] **Step 6: Full suite + typecheck + build**

Run: `npm run test && npm run typecheck && npm run build`
Expected: all tests PASS, `tsc` clean, `dist/cli.js` emitted.

- [ ] **Step 7: Manual smoke against the real spike app** (optional but recommended)

Create `/tmp/gs/goldsmith.config.yaml` pointing `android.appPath` at the SoFarYetSoClose release APK and one scene `flow: home`, add `/tmp/gs/.maestro/flows/home.yaml`, then:
Run: `node dist/cli.js doctor --config /tmp/gs/goldsmith.config.yaml`
Expected: node + maestro checks pass; the flow/app checks reflect reality.

- [ ] **Step 8: Commit**

```bash
git add src/cli.ts src/cli.test.ts
git commit -m "feat: goldsmith CLI (doctor/version/help)"
```

---

### Task 9: Project hygiene — NOTICE, SECURITY.md, README, LICENSE

**Files:**
- Create: `NOTICE`, `SECURITY.md`, `README.md`, `LICENSE`
- Modify: `package.json` (add `"license": "MIT"` now that the file exists)

**Interfaces:** none (docs only).

- [ ] **Step 1: Write `LICENSE`** — MIT, copyright `SudarshanTechLabs`.

- [ ] **Step 2: Write `NOTICE`**

```
goldsmith
Copyright (c) 2026 SudarshanTechLabs

This product's architecture is inspired by goldie (https://github.com/kacperkapusciak/goldie),
licensed MIT. No goldie source code is included.

goldsmith drives apps via Maestro (https://github.com/mobile-dev-inc/maestro),
licensed Apache-2.0, invoked as an external CLI and not redistributed here.
```

- [ ] **Step 3: Write `SECURITY.md`** — document the four guarantees: pinned/auditable deps (`npm ci`), secret-guard denylist + scanner, no localhost server (static studio, Phase 4), declarative non-executable config. State the pinned Maestro version and that analytics are disabled.

- [ ] **Step 4: Write `README.md`** — what goldsmith is, install (`npm ci && npm run build`), `goldsmith doctor`, config example pointer, security posture, attribution. No personal paths.

- [ ] **Step 5: Add `"license": "MIT"` to `package.json`** and run `npm run test` to confirm nothing broke.

- [ ] **Step 6: Verify no secrets and run the repo hygiene skill** — invoke `repo-setup-sudarshan` before any first push; confirm `.gitignore` covers keystores/`.env`/`local.properties` (already present).

- [ ] **Step 7: Commit**

```bash
git add NOTICE SECURITY.md README.md LICENSE package.json
git commit -m "docs: license, NOTICE, SECURITY, README"
```

---

## Self-Review

**1. Spec coverage (Phase 1 scope):**
- Declarative YAML config, no eval → Task 5. ✅
- Secret hygiene (paths + content) → Task 2, wired into Task 5 + Task 7. ✅
- Data-driven device registry incl. tablets → Task 3. ✅
- Data-driven store-spec table incl. Play/App Store → Task 4. ✅
- Pinned Maestro + version check + analytics-off → Task 6 (env), used by Task 7. ✅
- Preflight `doctor` → Task 7 + Task 8. ✅
- Supply-chain (exact pins, `npm ci`, minimal deps) → Task 1 + Global Constraints + Task 9 (SECURITY.md). ✅
- Attribution/NOTICE → Task 9. ✅

**2. Placeholder scan:** No "TBD"/"add error handling"/"similar to Task N". All code steps carry real code. ✅

**3. Type consistency:** `RunFn`/`ExecResult` shared between Tasks 6–8; `LoadedConfig` shape identical in Tasks 5, 7, 8; `getDevice`/`DeviceSpec` consistent across Tasks 3–4; `flowFileFor` defined once (Task 7) and used in its own tests; `Scene` union defined in Task 5 and matched by the `cfg.scenes` literal in Task 7's test. ✅

**Deferred to later phases (explicit, not gaps):**
- Maestro **binary SHA256 pinning + installer** — Phase 1 checks version match only; checksum verification lands with the installer step in Phase 2 (spike proved the value `29b675e1…cd991` for `2.10.0`).
- Device boot / status-bar / keyboard-locale pinning — Phases 2–3.
- capture → frame → preview → verify — Phases 2–3.
- Static studio export — Phase 4.
