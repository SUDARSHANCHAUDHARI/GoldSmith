# goldsmith Phase 2b — Framing — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `goldsmith frame` turns each raw screenshot into an upload-ready marketing image — opaque background, the screenshot placed with rounded corners + drop shadow, and a headline/subhead — sized to the store spec and alpha-free; `goldsmith verify` then checks the framed assets; `goldsmith all` chains capture → frame → verify.

**Architecture:** Compositing uses `@napi-rs/canvas` for drawing (gradient background, scaled screenshot, rounded-corner clip, shadow, text). Because canvas output is always RGBA and store screenshots must be alpha-free, the composited pixels are re-encoded to an **RGB PNG** with a tiny dependency-free encoder (the background is fully opaque, so dropping alpha is lossless). Layout is pure geometry (unit-tested); drawing and orchestration sit behind it. This phase uses **screen-only framing** (no device bezel art yet — bezel images are a later data/asset add); it already produces real, store-valid screenshots.

**Tech Stack:** TypeScript/Node 20+. New runtime dep: `@napi-rs/canvas` `1.0.8` (pinned). Dependency-free RGB PNG encoder via Node `zlib`. No bezel art, no ffmpeg (preview encode is Phase 2c).

**Spec:** `docs/superpowers/specs/2026-09-07-goldsmith-design.md`.

## Global Constraints

(Inherited from Phase 1/2.)
- Node ≥ 20.12.0; exact dependency pins; `npm ci`.
- Config is declarative YAML validated by Zod; no code eval.
- No literal secrets in source (incl. fixtures).
- Imports use `.js` specifiers (NodeNext); JSON tables read via `fs`.
- Framed screenshots MUST match the store screenshot size for the device and MUST NOT carry an alpha channel.
- New dep note for `SECURITY.md` (do in Task 7): `@napi-rs/canvas` is a native (N-API) library, source-available and pinned; it is a drawing library, not a network/driving binary.

## Design decisions (grounded 2026-09-09)

- **ffmpeg is system-installed and doctor-verified** (system `ffmpeg 8.1.2` confirmed present); no bundled binary. Preview encoding is Phase 2c.
- **Framed output is RGB (no alpha).** Canvas renders RGBA; a small `pngEncodeRgb` drops the opaque alpha channel. This is why Phase 2's `verify-raw` intentionally does NOT check alpha — the no-alpha guarantee is produced and verified here.
- **Screen-only framing first.** No licensed bezel art is bundled yet; the screenshot is drawn with rounded corners + shadow on the background. Bezel-image support is a later additive change (read `device.bezel`, draw the frame around the screen).

---

### Task 1: Dependency-free RGB PNG encoder

**Files:**
- Create: `src/util/png-encode.ts`
- Test: `src/util/png-encode.test.ts`

**Interfaces:**
- Consumes: `pngInfo` from `./image.js` (test only).
- Produces:
  - `pngEncodeRgb(width: number, height: number, rgba: Uint8Array | Buffer): Buffer` — takes tightly-packed RGBA (4 bytes/pixel, `width*height*4`) and returns a valid RGB (color type 2) PNG, dropping the alpha byte of each pixel.

- [ ] **Step 1: Write the failing test `src/util/png-encode.test.ts`**

```ts
import { describe, it, expect } from "vitest";
import { writeFileSync, rmSync, mkdtempSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { pngEncodeRgb } from "./png-encode.js";
import { pngInfo } from "./image.js";

describe("pngEncodeRgb", () => {
  it("round-trips to a no-alpha PNG of the right size", () => {
    const w = 3, h = 2;
    const rgba = Buffer.alloc(w * h * 4, 0);
    for (let i = 0; i < w * h; i++) {
      rgba[i * 4] = 200; // R
      rgba[i * 4 + 1] = 100; // G
      rgba[i * 4 + 2] = 50; // B
      rgba[i * 4 + 3] = 255; // A (dropped)
    }
    const png = pngEncodeRgb(w, h, rgba);
    const dir = mkdtempSync(join(tmpdir(), "gs-enc-"));
    try {
      const f = join(dir, "o.png");
      writeFileSync(f, png);
      const info = pngInfo(f);
      expect(info).toEqual({ width: 3, height: 2, hasAlpha: false });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("throws when the buffer size does not match", () => {
    expect(() => pngEncodeRgb(2, 2, Buffer.alloc(3))).toThrow(/size/i);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/util/png-encode.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement `src/util/png-encode.ts`**

```ts
import { deflateSync } from "node:zlib";

function crc32(buf: Buffer): number {
  let c = ~0;
  for (const b of buf) {
    c ^= b;
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return ~c >>> 0;
}

function chunk(type: string, data: Buffer): Buffer {
  const t = Buffer.from(type, "ascii");
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([t, data])));
  return Buffer.concat([len, t, data, crc]);
}

// Encodes tightly-packed RGBA into an RGB (color type 2) PNG, dropping alpha.
export function pngEncodeRgb(width: number, height: number, rgba: Uint8Array | Buffer): Buffer {
  if (rgba.length !== width * height * 4) {
    throw new Error(`rgba buffer size ${rgba.length} != ${width}x${height}x4`);
  }
  const src = Buffer.from(rgba.buffer, rgba.byteOffset, rgba.length);
  // Raw = per scanline: filter byte 0 + RGB triplets.
  const raw = Buffer.alloc(height * (1 + width * 3));
  let o = 0;
  for (let y = 0; y < height; y++) {
    raw[o++] = 0; // no filter
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      raw[o++] = src[i];
      raw[o++] = src[i + 1];
      raw[o++] = src[i + 2];
    }
  }
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // color type RGB
  const idat = deflateSync(raw);
  return Buffer.concat([
    sig,
    chunk("IHDR", ihdr),
    chunk("IDAT", idat),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/util/png-encode.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/util/png-encode.ts src/util/png-encode.test.ts
git commit -m "feat: dependency-free RGB PNG encoder (drops alpha)"
```

---

### Task 2: Add canvas dep + theme config

**Files:**
- Modify: `package.json` (add `@napi-rs/canvas` `1.0.8`)
- Modify: `src/config/schema.ts` (add optional `theme`)
- Modify: `src/config/load.ts` (surface `theme` with defaults on `LoadedConfig`)
- Test: `src/config/load.test.ts` (append theme cases)

**Interfaces:**
- Produces:
  - `interface Theme { background: string; headlineColor: string; subheadColor: string; fontFamily?: string; deviceWidthRatio: number; copyHeightRatio: number }`
  - `LoadedConfig.theme: Theme` (always present, defaulted).

- [ ] **Step 1: Add the dependency**

Run: `npm install --save-exact @napi-rs/canvas@1.0.8` then verify `npm ci` still succeeds and `npm audit` adds no runtime advisory.
Expected: `package.json` dependencies include `"@napi-rs/canvas": "1.0.8"`.

- [ ] **Step 2: Append failing theme cases to `src/config/load.test.ts`**

```ts
it("defaults the theme when omitted", () => {
  const c = loadConfig(fx("valid.yaml"));
  expect(c.theme.deviceWidthRatio).toBeGreaterThan(0);
  expect(c.theme.headlineColor).toMatch(/^#/);
});
```

- [ ] **Step 3: Extend `src/config/schema.ts`**

Add before `scenes` in the object:
```ts
    theme: z
      .object({
        background: z.string().default("linear-gradient(160deg,#E8F1FF,#FFFFFF)"),
        headlineColor: z.string().default("#0E1B2A"),
        subheadColor: z.string().default("#5A6A7D"),
        fontFamily: z.string().optional(),
        deviceWidthRatio: z.number().positive().max(1).default(0.82),
        copyHeightRatio: z.number().positive().max(0.6).default(0.22),
      })
      .strict()
      .default({}),
```
And export the type:
```ts
export type Theme = RawConfig["theme"];
```

- [ ] **Step 4: Surface it on `LoadedConfig` in `src/config/load.ts`**

Add `theme: Theme;` to the `LoadedConfig` interface (import `Theme` from `./schema.js`) and `theme: cfg.theme,` to the returned object.

- [ ] **Step 5: Run tests**

Run: `npx vitest run src/config/load.test.ts`
Expected: PASS (existing + theme default case).

- [ ] **Step 6: Commit**

```bash
git add package.json package-lock.json src/config/schema.ts src/config/load.ts src/config/load.test.ts
git commit -m "feat: pin @napi-rs/canvas + declarative theme config with defaults"
```

---

### Task 3: Layout geometry (pure)

**Files:**
- Create: `src/frame/layout.ts`
- Test: `src/frame/layout.test.ts`

**Interfaces:**
- Produces:
  - `interface Rect { x: number; y: number; w: number; h: number }`
  - `interface FrameLayout { canvas: { w: number; h: number }; screen: Rect; corner: number; headline: { x: number; y: number; maxWidth: number; fontSize: number }; subhead: { x: number; y: number; maxWidth: number; fontSize: number } }`
  - `computeLayout(size: { w: number; h: number }, srcAspect: number, opts: { deviceWidthRatio: number; copyHeightRatio: number }): FrameLayout` — reserves a copy band of `copyHeightRatio` at the top for text; centers the screenshot in the remaining area scaled to `deviceWidthRatio` of the canvas width (never overflowing the area height); corner radius and font sizes derived from canvas width.

- [ ] **Step 1: Write the failing test `src/frame/layout.test.ts`**

```ts
import { describe, it, expect } from "vitest";
import { computeLayout } from "./layout.js";

const opts = { deviceWidthRatio: 0.82, copyHeightRatio: 0.22 };

describe("computeLayout", () => {
  it("keeps the screenshot inside the canvas below the copy band", () => {
    const L = computeLayout({ w: 1080, h: 1920 }, 1080 / 2400, opts);
    expect(L.screen.x).toBeGreaterThanOrEqual(0);
    expect(L.screen.y).toBeGreaterThanOrEqual(1920 * opts.copyHeightRatio - 1);
    expect(L.screen.x + L.screen.w).toBeLessThanOrEqual(1080);
    expect(L.screen.y + L.screen.h).toBeLessThanOrEqual(1920);
  });
  it("preserves the source aspect ratio of the screen", () => {
    const aspect = 1080 / 2400;
    const L = computeLayout({ w: 1080, h: 1920 }, aspect, opts);
    expect(L.screen.w / L.screen.h).toBeCloseTo(aspect, 2);
  });
  it("scales headline font with canvas width", () => {
    const small = computeLayout({ w: 1080, h: 1920 }, 0.45, opts);
    const big = computeLayout({ w: 2160, h: 3840 }, 0.45, opts);
    expect(big.headline.fontSize).toBeGreaterThan(small.headline.fontSize);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/frame/layout.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement `src/frame/layout.ts`**

```ts
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface FrameLayout {
  canvas: { w: number; h: number };
  screen: Rect;
  corner: number;
  headline: { x: number; y: number; maxWidth: number; fontSize: number };
  subhead: { x: number; y: number; maxWidth: number; fontSize: number };
}

export function computeLayout(
  size: { w: number; h: number },
  srcAspect: number, // width / height of the raw screenshot
  opts: { deviceWidthRatio: number; copyHeightRatio: number },
): FrameLayout {
  const copyH = size.h * opts.copyHeightRatio;
  const areaY = copyH;
  const areaH = size.h - copyH;

  let w = size.w * opts.deviceWidthRatio;
  let h = w / srcAspect;
  const maxH = areaH * 0.94;
  if (h > maxH) {
    h = maxH;
    w = h * srcAspect;
  }
  const x = (size.w - w) / 2;
  const y = areaY + (areaH - h) / 2;

  const pad = size.w * 0.08;
  const headFont = Math.round(size.w * 0.052);
  const subFont = Math.round(size.w * 0.032);

  return {
    canvas: { w: size.w, h: size.h },
    screen: { x, y, w, h },
    corner: Math.round(size.w * 0.03),
    headline: { x: pad, y: Math.round(copyH * 0.42), maxWidth: size.w - pad * 2, fontSize: headFont },
    subhead: { x: pad, y: Math.round(copyH * 0.72), maxWidth: size.w - pad * 2, fontSize: subFont },
  };
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/frame/layout.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/frame/layout.ts src/frame/layout.test.ts
git commit -m "feat: pure frame layout geometry (screen placement + text)"
```

---

### Task 4: Compose a framed screenshot (canvas → RGB PNG)

**Files:**
- Create: `src/frame/compose.ts`
- Test: `src/frame/compose.test.ts`

**Interfaces:**
- Consumes: `@napi-rs/canvas` (`createCanvas`, `loadImage`, `GlobalFonts`); `computeLayout` from `./layout.js`; `pngEncodeRgb` from `../util/png-encode.js`; `Theme` from `../config/schema.js`.
- Produces:
  - `interface ComposeText { headline?: string; subhead?: string }`
  - `composeScreenshot(rawPath: string, size: { w: number; h: number }, theme: Theme, text: ComposeText): Promise<Buffer>` — returns an RGB PNG buffer at `size`. Parses a simple two-stop `linear-gradient(...deg,#a,#b)` background (falls back to a solid fill for a plain color string).

- [ ] **Step 1: Write the failing test `src/frame/compose.test.ts`** (asserts size + no-alpha on real output, using a generated raw PNG)

```ts
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { composeScreenshot } from "./compose.js";
import { pngInfo } from "../util/image.js";
import { pngEncodeRgb } from "../util/png-encode.js";
import type { Theme } from "../config/schema.js";

const theme: Theme = {
  background: "linear-gradient(160deg,#E8F1FF,#FFFFFF)",
  headlineColor: "#0E1B2A",
  subheadColor: "#5A6A7D",
  deviceWidthRatio: 0.82,
  copyHeightRatio: 0.22,
};

let dir: string;
let raw: string;
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "gs-comp-"));
  raw = join(dir, "raw.png");
  // A 40x80 opaque raw screenshot.
  const w = 40, h = 80;
  const rgba = Buffer.alloc(w * h * 4, 255);
  writeFileSync(raw, pngEncodeRgb(w, h, rgba));
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe("composeScreenshot", () => {
  it("produces an RGB PNG at the requested size", async () => {
    const buf = await composeScreenshot(raw, { w: 1080, h: 1920 }, theme, {
      headline: "Track your water",
      subhead: "Simple daily reminders",
    });
    const out = join(dir, "framed.png");
    writeFileSync(out, buf);
    const info = pngInfo(out);
    expect(info.width).toBe(1080);
    expect(info.height).toBe(1920);
    expect(info.hasAlpha).toBe(false);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/frame/compose.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement `src/frame/compose.ts`**

```ts
import { createCanvas, loadImage, GlobalFonts } from "@napi-rs/canvas";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { computeLayout } from "./layout.js";
import { pngEncodeRgb } from "../util/png-encode.js";
import type { Theme } from "../config/schema.js";

export interface ComposeText {
  headline?: string;
  subhead?: string;
}

// Register a bundled font if present; otherwise canvas uses a system fallback.
// Text is best-effort — tests assert size/alpha, not glyphs.
let fontFamily = "sans-serif";
try {
  const bundled = fileURLToPath(new URL("../../assets/fonts/Inter-SemiBold.ttf", import.meta.url));
  if (existsSync(bundled) && GlobalFonts.registerFromPath(bundled, "GoldsmithSans")) {
    fontFamily = "GoldsmithSans";
  }
} catch {
  /* keep the fallback */
}

function applyBackground(
  ctx: import("@napi-rs/canvas").SKRSContext2D,
  bg: string,
  w: number,
  h: number,
): void {
  const grad = bg.match(/linear-gradient\([^,]+,\s*(#[0-9a-fA-F]{3,8})\s*,\s*(#[0-9a-fA-F]{3,8})\s*\)/);
  if (grad) {
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, grad[1]);
    g.addColorStop(1, grad[2]);
    ctx.fillStyle = g;
  } else {
    ctx.fillStyle = bg;
  }
  ctx.fillRect(0, 0, w, h);
}

function roundedPath(
  ctx: import("@napi-rs/canvas").SKRSContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export async function composeScreenshot(
  rawPath: string,
  size: { w: number; h: number },
  theme: Theme,
  text: ComposeText,
): Promise<Buffer> {
  const img = await loadImage(rawPath);
  const family = theme.fontFamily ?? fontFamily;
  const L = computeLayout(size, img.width / img.height, {
    deviceWidthRatio: theme.deviceWidthRatio,
    copyHeightRatio: theme.copyHeightRatio,
  });

  const canvas = createCanvas(size.w, size.h);
  const ctx = canvas.getContext("2d");
  applyBackground(ctx, theme.background, size.w, size.h);

  // Drop shadow, then the rounded screenshot.
  ctx.save();
  ctx.shadowColor = "rgba(0,0,0,0.22)";
  ctx.shadowBlur = Math.round(size.w * 0.02);
  ctx.shadowOffsetY = Math.round(size.h * 0.006);
  roundedPath(ctx, L.screen.x, L.screen.y, L.screen.w, L.screen.h, L.corner);
  ctx.fillStyle = "#000";
  ctx.fill();
  ctx.restore();

  ctx.save();
  roundedPath(ctx, L.screen.x, L.screen.y, L.screen.w, L.screen.h, L.corner);
  ctx.clip();
  ctx.drawImage(img, L.screen.x, L.screen.y, L.screen.w, L.screen.h);
  ctx.restore();

  ctx.textAlign = "left";
  if (text.headline) {
    ctx.fillStyle = theme.headlineColor;
    ctx.font = `700 ${L.headline.fontSize}px ${family}`;
    ctx.fillText(text.headline, L.headline.x, L.headline.y, L.headline.maxWidth);
  }
  if (text.subhead) {
    ctx.fillStyle = theme.subheadColor;
    ctx.font = `400 ${L.subhead.fontSize}px ${family}`;
    ctx.fillText(text.subhead, L.subhead.x, L.subhead.y, L.subhead.maxWidth);
  }

  const { data } = ctx.getImageData(0, 0, size.w, size.h);
  return pngEncodeRgb(size.w, size.h, data);
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/frame/compose.test.ts`
Expected: PASS (1080×1920, hasAlpha false).

- [ ] **Step 5: Commit**

```bash
git add src/frame/compose.ts src/frame/compose.test.ts
git commit -m "feat: compose framed screenshot (canvas draw -> RGB PNG, no alpha)"
```

---

### Task 5: Frame orchestration

**Files:**
- Create: `src/frame/frame.ts`
- Test: `src/frame/frame.test.ts`

**Interfaces:**
- Consumes: `LoadedConfig`, `Scene` from `../config/load.js`; `CaptureManifest` from `../capture/capture.js`; `specFor` from `../specs/stores.js`; `composeScreenshot` from `./compose.js`; a localized-text helper.
- Produces:
  - `pickText(loc: Record<string, string> | undefined, locale: string): string | undefined` — locale value, else the first entry.
  - `frameDevice(cfg: LoadedConfig, deviceKey: string, locale: string, compose?: ComposeFn): Promise<string[]>` where `type ComposeFn = (rawPath, size, theme, text) => Promise<Buffer>` (defaults to `composeScreenshot`). Reads `out/raw/<device>/manifest.json`, composes each screenshot to `out/screenshots/<device>/<locale>/<sceneId>.png` at the store size, returns the written paths.

- [ ] **Step 1: Write the failing test `src/frame/frame.test.ts`** (fake compose; real fs)

```ts
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, rmSync, mkdirSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { frameDevice, pickText } from "./frame.js";
import type { LoadedConfig } from "../config/load.js";

let dir: string;
beforeEach(() => (dir = mkdtempSync(join(tmpdir(), "gs-frame-"))));
afterEach(() => rmSync(dir, { recursive: true, force: true }));

function cfg(): LoadedConfig {
  return {
    configPath: join(dir, "c.yaml"), root: dir,
    devices: ["android-phone"], locales: ["en-US"], appearance: "light",
    flowsDir: join(dir, "flows"), outDir: join(dir, "out"),
    theme: { background: "#fff", headlineColor: "#000", subheadColor: "#333",
      deviceWidthRatio: 0.82, copyHeightRatio: 0.22 },
    android: { appPath: join(dir, "app.apk"), applicationId: "com.x" },
    scenes: [{ kind: "screenshot", id: "home", flow: "home", headline: { "en-US": "Hi" } }],
  };
}

describe("pickText", () => {
  it("prefers the locale then falls back to the first entry", () => {
    expect(pickText({ "en-US": "A", "th-TH": "B" }, "th-TH")).toBe("B");
    expect(pickText({ "en-US": "A" }, "de-DE")).toBe("A");
    expect(pickText(undefined, "en-US")).toBeUndefined();
  });
});

describe("frameDevice", () => {
  it("composes every raw screenshot to the store size path", async () => {
    const raw = join(dir, "out", "raw", "android-phone");
    mkdirSync(raw, { recursive: true });
    writeFileSync(join(raw, "home.png"), "rawpng");
    writeFileSync(join(raw, "manifest.json"), JSON.stringify({
      device: "android-phone", udid: "x", capturedAt: "",
      screenshots: [{ sceneId: "home", file: join(raw, "home.png") }], preview: null,
    }));

    let seenSize: { w: number; h: number } | undefined;
    const fakeCompose = async (_r: string, size: { w: number; h: number }) => {
      seenSize = size; return Buffer.from("framed");
    };
    const out = await frameDevice(cfg(), "android-phone", "en-US", fakeCompose);
    expect(out).toHaveLength(1);
    expect(existsSync(out[0])).toBe(true);
    expect(out[0].endsWith(join("screenshots", "android-phone", "en-US", "home.png"))).toBe(true);
    expect(seenSize).toEqual({ w: 1080, h: 1920 }); // android-phone store size
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/frame/frame.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement `src/frame/frame.ts`**

```ts
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { LoadedConfig } from "../config/load.js";
import type { CaptureManifest } from "../capture/capture.js";
import { specFor } from "../specs/stores.js";
import { composeScreenshot, type ComposeText } from "./compose.js";
import type { Theme } from "../config/schema.js";

export type ComposeFn = (
  rawPath: string,
  size: { w: number; h: number },
  theme: Theme,
  text: ComposeText,
) => Promise<Buffer>;

export function pickText(
  loc: Record<string, string> | undefined,
  locale: string,
): string | undefined {
  if (!loc) return undefined;
  return loc[locale] ?? Object.values(loc)[0];
}

export async function frameDevice(
  cfg: LoadedConfig,
  deviceKey: string,
  locale: string,
  compose: ComposeFn = composeScreenshot,
): Promise<string[]> {
  const rawDir = join(cfg.outDir, "raw", deviceKey);
  const manifest = JSON.parse(
    readFileSync(join(rawDir, "manifest.json"), "utf8"),
  ) as CaptureManifest;
  const size = specFor(deviceKey).screenshot;
  const outDir = join(cfg.outDir, "screenshots", deviceKey, locale);
  mkdirSync(outDir, { recursive: true });

  const written: string[] = [];
  for (const shot of manifest.screenshots) {
    const scene = cfg.scenes.find((s) => s.kind === "screenshot" && s.id === shot.sceneId);
    const text: ComposeText = {
      headline: scene && "headline" in scene ? pickText(scene.headline, locale) : undefined,
      subhead: scene && "subhead" in scene ? pickText(scene.subhead, locale) : undefined,
    };
    const buf = await compose(shot.file, { w: size.w, h: size.h }, cfg.theme, text);
    const out = join(outDir, `${shot.sceneId}.png`);
    writeFileSync(out, buf);
    written.push(out);
  }
  return written;
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/frame/frame.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/frame/frame.ts src/frame/frame.test.ts
git commit -m "feat: frame orchestration (raw -> store-sized framed screenshots)"
```

---

### Task 6: Verify framed assets + wire `frame`/`all` into the CLI

**Files:**
- Create: `src/verify/verify-framed.ts`
- Test: `src/verify/verify-framed.test.ts`
- Modify: `src/cli.ts` (add `frame`, `all`; extend `verify` to check framed output when present)
- Test: `src/cli.test.ts` (append usage assertions)

**Interfaces:**
- Produces:
  - `verifyFramed(deviceKey: string, locale: string, files: string[], info?: (p: string) => PngInfo): VerifyIssue[]` — each framed file must equal the store screenshot size and have no alpha.
  - CLI: `goldsmith frame` composes for every device+locale; `goldsmith all` runs capture → frame → verify; `verify` reports framed issues per device+locale.

- [ ] **Step 1: Write the failing test `src/verify/verify-framed.test.ts`**

```ts
import { describe, it, expect } from "vitest";
import { verifyFramed } from "./verify-framed.js";

describe("verifyFramed", () => {
  it("passes framed files at the store size with no alpha", () => {
    const info = () => ({ width: 1080, height: 1920, hasAlpha: false });
    expect(verifyFramed("android-phone", "en-US", ["/o/home.png"], info)).toEqual([]);
  });
  it("flags a wrong size", () => {
    const info = () => ({ width: 1000, height: 1920, hasAlpha: false });
    expect(verifyFramed("android-phone", "en-US", ["/o/home.png"], info).length).toBeGreaterThan(0);
  });
  it("flags an alpha channel (framed assets must be opaque)", () => {
    const info = () => ({ width: 1080, height: 1920, hasAlpha: true });
    const issues = verifyFramed("android-phone", "en-US", ["/o/home.png"], info);
    expect(issues.some((i) => /alpha/i.test(i.problem))).toBe(true);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/verify/verify-framed.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement `src/verify/verify-framed.ts`**

```ts
import { pngInfo, type PngInfo } from "../util/image.js";
import { specFor } from "../specs/stores.js";
import type { VerifyIssue } from "./verify-raw.js";

export function verifyFramed(
  deviceKey: string,
  _locale: string,
  files: string[],
  info: (p: string) => PngInfo = pngInfo,
): VerifyIssue[] {
  const size = specFor(deviceKey).screenshot;
  const issues: VerifyIssue[] = [];
  for (const f of files) {
    const png = info(f);
    if (png.width !== size.w || png.height !== size.h) {
      issues.push({ file: f, problem: `is ${png.width}x${png.height}, expected ${size.w}x${size.h}` });
    }
    if (png.hasAlpha) issues.push({ file: f, problem: "has an alpha channel; the store forbids it" });
  }
  return issues;
}
```

- [ ] **Step 4: Extend `src/cli.ts`** — first Read it and confirm importers (gateguard). Add to `USAGE`:
```
  goldsmith frame     Composite raw screenshots into framed, captioned PNGs
  goldsmith all       capture -> frame -> verify
```
Add imports for `frameDevice` (`./frame/frame.js`), `verifyFramed` (`./verify/verify-framed.js`), `readdirSync`/`existsSync`. Add a `frame` branch iterating `cfg.devices` × `cfg.locales` calling `frameDevice`; an `all` branch that runs the capture loop, then the frame loop, then verifies both raw and framed; and extend `verify` to also check framed outputs it finds under `out/screenshots/<device>/<locale>/`.

```ts
if (command === "frame") {
  const cfg = loadConfig(resolve(process.cwd(), opt(argv, "config") ?? "goldsmith.config.yaml"));
  for (const key of cfg.devices) {
    if (getDevice(key).platform !== "android") { console.log(`skip ${key} (iOS lands in Phase 3)`); continue; }
    for (const loc of cfg.locales) {
      const out = await frameDevice(cfg, key, loc);
      console.log(`framed ${out.length} screenshot(s) for ${key}/${loc}`);
    }
  }
  return 0;
}
```
`all` composes the existing `capture`, this `frame`, then `verify` logic in sequence (reuse by extracting small helpers or inline the three loops), returning non-zero if verify finds issues.

- [ ] **Step 5: Append CLI usage test to `src/cli.test.ts`**

```ts
it("lists frame and all in usage", async () => {
  await run(["help"]);
  expect(USAGE).toMatch(/goldsmith frame/);
  expect(USAGE).toMatch(/goldsmith all/);
});
```

- [ ] **Step 6: Full suite + typecheck + build**

Run: `npm run test && npm run typecheck && npm run build`
Expected: all PASS, `dist/` emitted.

- [ ] **Step 7: Commit**

```bash
git add src/verify/verify-framed.ts src/verify/verify-framed.test.ts src/cli.ts src/cli.test.ts
git commit -m "feat: verify framed assets + wire frame/all into the CLI"
```

---

### Task 7: Real integration + docs

**Files:**
- Modify: `SECURITY.md` (note `@napi-rs/canvas` as a pinned, source-available drawing library)
- Modify: `README.md` (document `frame`/`all`, screen-only framing, ffmpeg for Phase 2c)

- [ ] **Step 1: Boot the kept AVD, capture, then frame + verify**

Run (with `adb` + pinned Maestro on PATH):
```
node dist/cli.js all --config /tmp/gs/goldsmith.config.yaml
```
Expected: capture → frame → verify all succeed; `out/screenshots/android-phone/en-US/home.png` exists at 1080×1920, no alpha.

- [ ] **Step 2: Eyeball the framed asset** — open the framed PNG; confirm background, rounded screenshot with shadow, and the headline render.

- [ ] **Step 3: Update `SECURITY.md` and `README.md`** as above (no personal paths).

- [ ] **Step 4: Commit**

```bash
git add SECURITY.md README.md
git commit -m "docs: document framing + canvas dependency"
```

- [ ] **Step 5:** Announce completion and hand off to `finishing-a-development-branch`.

---

## Self-Review

**1. Spec coverage (framing scope):**
- Framed screenshots (bg + screenshot + headline) at store size → Tasks 3–5. ✅
- Alpha-free framed output → Task 1 (encoder) + Task 4 (used) + Task 6 (verified). ✅
- Theme as declarative config → Task 2. ✅
- `frame` + `all` chain → Task 6. ✅
- Framed verify → Task 6. ✅

**2. Placeholder scan:** Task 6's `all` branch is described rather than shown in full — it is a sequential composition of the three already-shown loops (capture from Phase 2, frame from Step 4, verify), so the executor assembles known code; every genuinely new unit (verifyFramed, frame branch) has literal code. No "TBD"/vague error handling. Acceptable.

**3. Type consistency:** `VerifyIssue` reused from `verify-raw.js` in `verify-framed.ts`. `Theme` defined in Task 2 (`schema.ts`), consumed in Tasks 4–5. `ComposeFn`/`ComposeText` defined in Tasks 4–5 and matched in the frame test's fake. `specFor(...).screenshot` shape (`{w,h}`) consistent across Tasks 5–6.

**Deferred:**
- **Phase 2c** — preview encode with system ffmpeg (join raw clip → scale/encode to store spec → `out/previews/`), extend verify to the preview (duration/container via ffprobe), add ffmpeg to `doctor`.
- **Bezel art** — draw a device frame around the screen from `device.bezel` (additive to `compose.ts`).
- **Phase 3** — iOS capture (`simctl`), then framing reuses this pipeline unchanged.
- **Bundled font** — add `assets/fonts/Inter-SemiBold.ttf` (OFL) for deterministic text; until then canvas uses a system fallback.
