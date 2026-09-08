# goldsmith

Open, secure App Store & Google Play screenshot and preview generator.

goldsmith drives a real simulator/emulator through recorded flows, frames the
captures with device bezels, backgrounds and marketing copy, and validates the
output against each store's upload specification. It is framework-agnostic
(SwiftUI, UIKit, Jetpack Compose, Flutter, React Native, KMP) because it drives
the running app, not the UI toolkit.

The driving engine is [Maestro](https://github.com/mobile-dev-inc/maestro)
(Apache-2.0) — fully open and auditable, with no proprietary binaries.

> **Status:** Phase 1 (foundation + safety). The pipeline stages
> (capture → frame → preview → verify → studio) land in later phases. Today's
> working surface is `goldsmith doctor` plus the config, security, registry and
> engine-check core.

## Requirements

- Node ≥ 20.12
- Maestro `2.10.0` on `PATH` (pinned; `doctor` verifies the version)
- Android: Android SDK (`adb`, an emulator/AVD), a release `.apk`
- iOS: Xcode simulators, a release `.app` (later phases)

## Install

```bash
npm ci
npm run build
```

## Usage

```bash
# Preflight: toolchain, pinned Maestro, devices, referenced flows, secret scan
node dist/cli.js doctor --config ./goldsmith.config.yaml

# During development (no build step)
npm run dev -- doctor --config ./goldsmith.config.yaml
```

## Configuration

Config is declarative YAML (never executable). See
[`goldsmith.config.example.yaml`](goldsmith.config.example.yaml). Paths resolve
against the config file. Device keys come from the data-driven registry
(`src/registry/devices.json`): `android-phone`, `android-tablet-10`,
`iphone-6.9`, `ipad-13`.

Flows are [Maestro](https://maestro.mobile.dev) YAML files under `flowsDir`
(default `.maestro/flows`); a scene's `flow: home` maps to `flowsDir/home.yaml`.

## Security

goldsmith is built to a strict security posture — pinned/auditable
dependencies, an active secret-hygiene guard, a server-less static studio, and
non-executable config. See [SECURITY.md](SECURITY.md).

## Development

```bash
npm test         # vitest, headless
npm run typecheck
npm run build
```

## License & attribution

MIT — see [LICENSE](LICENSE). Architecture inspired by
[goldie](https://github.com/kacperkapusciak/goldie) (MIT; no source copied);
driven by [Maestro](https://github.com/mobile-dev-inc/maestro) (Apache-2.0,
invoked not redistributed). See [NOTICE](NOTICE).
