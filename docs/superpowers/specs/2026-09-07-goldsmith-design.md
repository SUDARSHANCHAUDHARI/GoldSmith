# goldsmith — Design Spec

- **Date:** 2026-09-07
- **Status:** Approved design (pre-implementation)
- **Owner:** SudarshanTechLabs (Sudarshan)
- **Repo:** [GoldSmith](https://github.com/SUDARSHANCHAUDHARI/GoldSmith)

---

## 1. Summary

`goldsmith` generates App Store and Google Play **screenshots and preview videos**
for iOS and Android apps by driving a real simulator/emulator through recorded
flows, then framing the captures with device bezels, backgrounds, and marketing
copy, and validating the output against each store's upload specifications.

It is a **ground-up reimplementation of the architecture pioneered by
[goldie](https://github.com/kacperkapusciak/goldie) (MIT)**, with two deliberate
departures:

1. The proprietary driving engine (`@swmansion/argent`, which ships closed
   binaries licensed "for project use only") is replaced by
   **[Maestro](https://github.com/mobile-dev-inc/maestro) (Apache-2.0)** — a
   fully open, auditable, framework-agnostic flow-replay engine.
2. Security is a first-class design constraint, not an afterthought (see §6).

We reuse goldie's *ideas and structure* (which are excellent), not its source
files. A `NOTICE` file credits goldie (MIT) and Maestro (Apache-2.0).

### Non-goals (v1)
- No portfolio/batch mode across many app configs (planned; see §9).
- No web-app screenshots (Maestro supports web; out of scope here).
- No physical-device capture (simulators/emulators only — a safety choice, see §4).
- No cloud/CI runner (local tool; CI-friendly but not a hosted service).

---

## 2. Goals & success criteria

| Goal | Verifiable success criterion |
|------|------------------------------|
| Framework-agnostic capture | Drives a release build (RN, Flutter, native, Compose, SwiftUI) with no app source, via Maestro. |
| Correct store assets | Output PNG/video dimensions match the spec table for every target device; `verify` passes. |
| Android + iOS parity | Both platforms produce phone **and tablet** assets from shared config. |
| Fully open / auditable stack | Zero proprietary binaries; every dependency is source-readable and version-pinned. |
| No secret leakage | Tool refuses to read/emit keystores, signing creds, `local.properties`, etc.; guard unit-tested. |
| Config cannot execute code | Config is declarative YAML validated by schema; no `eval`/`jiti`. |
| Deterministic captures | Two runs of the same flow on the same device produce byte-identical screenshots. |

---

## 3. Architecture

TypeScript / Node 20+. Single-purpose modules, each independently testable.

```
src/
  config/       Load + validate declarative YAML config (Zod). No code eval.
  engine/       Thin Maestro CLI wrapper: shell out, parse JSON/output.
  device/       simctl (iOS) + adb/avd (Android): resolve, boot, status-bar
                pin, appearance, keyboard/locale pin. Refuses physical devices.
  capture/      Reinstall release build -> warm up -> run flows -> out/raw/.
  render/       Canvas compositing: bezel + background + headline/subhead.
  registry/     Data-driven DEVICE table (JSON): bezel art, geometry, sizes.
  specs/        Data-driven STORE-SPEC table (JSON): Apple + Play, incl. tablets.
  studio/       Static self-contained HTML export (NO server).
  security/     secret-guard: path denylist + content scanner (cross-cutting).
  cli/          Command dispatch + usage.
```

### 3.1 Module contracts (what each does / how used / what it depends on)

- **config/** — `loadConfig(path): GoldsmithConfig`. Parses YAML, validates with a
  Zod schema, resolves relative paths against the config file, and runs the
  secret-guard path check on every resolved path. Throws typed validation
  errors. Depends on: `yaml`, `zod`, `security/`.
- **engine/** — `runFlow(flowPath, deviceId): FlowReport`, `screenshot(...)`,
  `startRecording(...)`, `stopRecording(...)`, `maestroVersion()`. Shells out to
  the pinned Maestro CLI; never throws on flow failure (returns `ok`/`failed`).
  Depends on: Maestro CLI (external), `exec` util.
- **device/** — platform abstraction over `simctl` and `adb`/`avd`. Boots the
  right simulator/emulator by device key, pins the marketing status bar (9:41,
  full battery/signal), sets appearance, and (iOS) pins keyboard/locale to make
  typed copy exact. **Refuses to target physical devices** (would reinstall over
  real user data). Depends on: `xcrun simctl`, `adb`, `emulator` (external).
- **capture/** — orchestrates one device's run: prepare device -> reinstall the
  **release** build (wipes data for determinism) -> warm up -> run each
  screenshot flow + each preview segment -> write `out/raw/<device>/`. Depends
  on: `device/`, `engine/`, `config/`.
- **render/** — composites raw screenshots into framed, captioned PNGs at the
  store-required size, using `@napi-rs/canvas`. Reads bezel art + geometry from
  `registry/`. Depends on: `@napi-rs/canvas`, `registry/`.
- **registry/** — the data-driven device table (see §5). Adding a device is a
  JSON row, not a code change. Pure data + typed loader.
- **specs/** — the data-driven store-spec table (see §5). Drives `verify`.
- **studio/** — `exportStudio(cfg): string` renders one self-contained
  `out/studio.html` with all assets inlined as data URIs, a strict CSP meta tag,
  and zero external network calls. Replaces goldie's localhost server.
- **security/** — `secretGuard`: (a) `assertSafePath(p)` rejects secret-bearing
  paths; (b) `scanContent(bytes)` flags secret patterns before any write/export.
  Used by config, capture, and studio. Depends on: nothing (self-contained).
- **cli/** — parses argv, dispatches to commands, formats errors. Depends on all.

### 3.2 Commands

```
goldsmith doctor      Preflight: toolchain, pinned Maestro + checksum, devices,
                      flows exist, secret scan of config + resolved paths.
goldsmith capture     Replay flows, save raw screenshots + clips.
goldsmith frame       Composite raw screenshots into framed, captioned PNGs.
goldsmith preview     Join raw clips into the preview video (per store spec).
goldsmith verify      Check finished assets against the store spec table.
goldsmith studio      Export the static out/studio.html preview.
goldsmith all         doctor -> capture -> frame -> preview -> verify -> studio.
goldsmith version     Print version.
```

---

## 4. Data flow

```
config.yaml
   |  (loadConfig + secret-guard path check)
   v
doctor  --- preflight gate: toolchain / Maestro checksum / devices / flows / secret scan
   |
   v
capture (per device: boot -> reinstall RELEASE -> warm up -> flows -> out/raw/)
   |
   v
frame (composite -> out/screenshots/<device>/<locale>/)
   |
   v
preview (join clips -> encode to store spec -> out/previews/<device>/<locale>/)
   |
   v
verify (assert every asset against specs/ table)
   |
   v
studio (inline everything -> out/studio.html, static)
```

Determinism note (carried over from goldie, verified in their source): reinstall
before capture wipes app data so record-creating flows start from identical empty
state; the marketing status bar is re-pinned per capture with a short settle to
avoid a half-applied status-bar race.

---

## 5. Data-driven registries (the goldie gap we close)

goldie hardcodes exactly two device keys in `specs.ts`. goldsmith externalizes
this so coverage grows without code changes.

### 5.1 Device registry (`registry/devices.json`) — shape

```jsonc
{
  "iphone-6.9":   { "platform": "ios", "class": "phone",  "simulatorName": "iPhone 17 Pro Max",
                    "native": {"w":1320,"h":2868}, "bezel": "assets/bezel/iphone-17-pro.png" },
  "ipad-13":      { "platform": "ios", "class": "tablet", "simulatorName": "iPad Pro 13-inch (M4)",
                    "native": {"w":2064,"h":2752}, "bezel": "assets/bezel/ipad-pro-13.png" },
  "android-phone":  { "platform": "android", "class": "phone",
                    "avdDeviceNames": ["pixel_10_pro","pixel_9_pro"], "native": null,
                    "bezel": "assets/bezel/pixel-10-pro.webp" },
  "android-tablet-10": { "platform": "android", "class": "tablet",
                    "avdDeviceNames": ["pixel_tablet"], "native": null,
                    "bezel": "assets/bezel/pixel-tablet.webp" }
}
```

(Exact simulator names, AVD profiles, native sizes, and bezel art to be confirmed
during Phase 2/3 against the installed toolchain — treated as data, not code.)

### 5.2 Store-spec table (`specs/stores.json`) — shape

Encodes required upload sizes + preview constraints per store/device class,
including **tablet sizes goldie omits**:
- Apple: iPhone 6.9" (1320x2868), iPad 13" screenshot + app-preview sizes,
  preview duration 15-30s, H.264, ~11 Mbps, <=500MB, no alpha.
- Play: phone (min side 320, max 3840, 9:16 or 16:9), 7" and 10" tablet slots;
  no video upload (preview is a YouTube link rendered at a YouTube-friendly size).

Source of truth for numbers: Apple App Store Connect reference and Play Console
help — values captured with a "verified <date>" comment, re-checkable.

---

## 6. Security design (all four requirements, built in)

### 6.1 Supply chain / no black boxes
- Exact version pins in `package.json` (no `^`/`~`); committed lockfile; installs
  via `npm ci`.
- Minimal dependency set: `@napi-rs/canvas`, `yaml`, `zod`, plus ffmpeg (system or
  `ffmpeg-static`, pinned). No proprietary binaries.
- Maestro installed at a **pinned version**, verified by **SHA256** before use;
  `doctor` fails if the checksum or version drifts.
- `SECURITY.md` + a dependency-provenance note listing every dep, its license, and
  why it is present.

### 6.2 Never leak secrets
- `security/secret-guard.ts`:
  - **Path denylist** (refuse to resolve/read): `*.jks`, `*.keystore`,
    `keystore.properties`, `signing.properties`, `local.properties`,
    `google-services*.json`, `.env`, `.env.*` (except `.env.example`),
    `*.pem`, `~/.ssh`, `~/.aws`.
  - **Content scanner** over config + every output/export before write: high-entropy
    strings, known key prefixes (AKIA, `-----BEGIN … PRIVATE KEY-----`, Google API
    keys, etc.).
  - Runs in `doctor` (fail fast) and again before any file is written or exported.
- Unit-tested with fixtures containing fake keys that MUST be blocked.
- Aligns with the user's existing `security-scan.py` / trufflehog philosophy.

### 6.3 Studio hardening — solved by elimination
- **No localhost server.** `studio` renders one self-contained `out/studio.html`:
  assets inlined as data URIs, `<meta http-equiv="Content-Security-Policy">` with
  `default-src 'none'; img-src data:; style-src 'unsafe-inline'`, no external
  fetch, no script that reads the filesystem. Removes goldie's loopback /
  arbitrary-file-read / CSP surface by construction.

### 6.4 Config is data, not code
- Config is **YAML**, validated by a **Zod** schema. No `eval`, no `jiti`, no
  executable config. A hostile config can only fail validation, never run code.
- Flows are Maestro YAML — already declarative.

---

## 7. Testing strategy

- **Unit**
  - `secret-guard`: fake-key fixtures blocked; safe paths allowed.
  - `registry`/`specs`: every device resolves to a valid size; spec table
    internally consistent.
  - `config`: rejects malformed YAML, unknown keys, and code-injection attempts;
    accepts the example config.
  - `render`: composited PNG matches the target size for each device class.
- **Integration**
  - A tiny sample app + 2 Maestro flows run end-to-end (`all`) producing
    correct-sized, alpha-free screenshots and a spec-conformant preview.
- **Preflight**
  - `doctor` is itself a runnable self-check used in CI.

Success is eval-gated (per the user's grounding/eval-loop preference): a phase is
"done" only when its tests pass and `verify` is green on real output.

---

## 8. Licensing & attribution

- goldsmith is original code. `LICENSE`: MIT (or the user's chosen license at
  publish time).
- `NOTICE` credits: goldie (MIT — architecture inspiration) and Maestro
  (Apache-2.0 — driving engine, invoked as an external CLI, not redistributed).
- No goldie or argent source files are copied. No argent proprietary binaries are
  used or redistributed.
- Publish-ready hygiene from day one (no personal paths in tracked files, README,
  `.gitignore` covering keystores/`.env`/`local.properties`, `repo-setup-sudarshan`
  run before first push).

---

## 9. Phasing

Each phase is independently testable and lands as its own small feature branch/PR
(per the user's one-feature-one-PR rule).

1. **Skeleton + safety** — repo hygiene, config schema + loader, `secret-guard`,
   `doctor`, device + spec registries, CLI dispatch. Exit: `doctor` runs, guard
   tests green.
2. **Android pipeline** — capture -> frame -> preview -> verify for Android phone +
   tablet. Exit: real assets pass `verify`.
3. **iOS pipeline** — same for iPhone + iPad. Exit: real assets pass `verify`.
4. **Static studio export** — `out/studio.html`. Exit: opens offline, no external
   requests, CSP enforced.

**Future (post-v1):** portfolio/batch mode across many app configs (the user's 20+
apps), Android IME/autocorrect pinning parity, additional device classes.

---

## 10. Open questions (to resolve during implementation, not blocking)

- Exact bezel art source per device (bundle our own vs. generate) — Phase 2/3.
- ffmpeg: system dependency vs. pinned `ffmpeg-static` — decide in Phase 1 against
  the security posture (pinned static binary is more reproducible).
- Final license choice at publish time (MIT assumed).
