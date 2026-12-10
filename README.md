# goldsmith

Open, secure App Store & Google Play screenshot and preview generator.

goldsmith drives a real simulator/emulator through recorded flows, frames the
captures with device bezels, backgrounds and marketing copy, and validates the
output against each store's upload specification. It is framework-agnostic
(SwiftUI, UIKit, Jetpack Compose, Flutter, React Native, KMP) because it drives
the running app, not the UI toolkit.

The driving engine is [Maestro](https://github.com/mobile-dev-inc/maestro)
(Apache-2.0) — fully open and auditable, with no proprietary binaries.

> **Status:** The full pipeline works end-to-end on **Android and iOS**.
> `goldsmith all` drives the app through its flows (Maestro), captures screenshots
> (`adb` / `simctl`), composites them into framed, captioned, store-sized PNGs
> (a neutral vector device bezel with bundled Inter type, or `theme.frameStyle:
> screen-only`), encodes the recorded preview into an H.264/yuv420p clip (system
> `ffmpeg`, App Store duration/size bounds enforced), and verifies everything.
> iOS capture is simulator-only.

## Requirements

- Node ≥ 20.12
- Maestro `2.10.0` on `PATH` (pinned; `doctor` verifies the version)
- `ffmpeg` + `ffprobe` on `PATH` (for preview encode/verify; `doctor` checks `ffmpeg`)
- Android: Android SDK (`adb`, an emulator/AVD), a release `.apk`
- iOS: Xcode simulators, a release `.app` (later phases)

## Install

```bash
npm ci
npm run build
```

## Usage

```bash
# Scaffold goldsmith.config.yaml + a starter Maestro flow (run in the app repo)
node dist/cli.js init --app-id com.example.app

# Preflight: toolchain, pinned Maestro, devices, referenced flows, secret scan
node dist/cli.js doctor --config ./goldsmith.config.yaml

# Full Android pipeline: capture -> frame -> verify
node dist/cli.js all --config ./goldsmith.config.yaml
# out/screenshots/<device>/<locale>/<scene>.png  (framed, store-sized, no alpha)

# Or a single stage: capture | frame | verify
node dist/cli.js frame --config ./goldsmith.config.yaml

# During development (no build step)
npm run dev -- doctor --config ./goldsmith.config.yaml
```

## Portfolio mode

Run a stage across many apps from one manifest — a broken app never aborts the
batch; a summary reports each app's result.

```yaml
# goldsmith.portfolio.yaml — paths resolve against this file
apps:
  - name: HydraTrack
    config: ../HydraTrack/goldsmith.config.yaml
  - name: SoFarYetSoClose
    config: ../SoFarYetSoClose/goldsmith.config.yaml
```

```bash
node dist/cli.js portfolio doctor --manifest ./goldsmith.portfolio.yaml
node dist/cli.js portfolio all    --manifest ./goldsmith.portfolio.yaml
# stage is any of: doctor | capture | frame | preview | verify | all (default all)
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

---

## About

I'm Sudarshan Kishor Chaudhari, a Senior Quality Engineer, Test Automation specialist, and AI systems builder based in Bangkok, Thailand.

I have 13+ years of experience in software quality engineering, working across SaaS, fintech, gaming, web, mobile, cloud, and digital signage platforms. My background combines hands-on test automation with QA leadership, test strategy, CI/CD, release quality, production investigation, and cross-platform validation.

Alongside my professional QA career, I run [SudarshanTechLabs](https://sudarshantechlabs.com/), my independent engineering and product lab where I design, build, test, and ship software across Android, web, AI, cybersecurity, developer tooling, and cross-platform applications.

### What I work on

- ⚙️ **Quality Engineering & Test Automation** — Playwright, Selenium, Cypress, Appium, API testing, automation frameworks, end-to-end testing, CI/CD, release gates, GitHub Actions, risk-based testing, and production validation
- 🤖 **AI Systems & Automation** — AI agents, multi-agent orchestration, MCP servers, AI-assisted QA, prompt tooling, developer workflows, automation systems, and Claude Code plugins
- 📱 **Mobile & Cross-Platform Applications** — Android applications built with Kotlin and Jetpack Compose, Google Play releases, automated build and publishing pipelines, and cross-platform development spanning iOS, web, Windows, and macOS
- 🌐 **Web Applications & Platforms** — Full-stack applications using Next.js, TypeScript, Firebase, Cloudflare, REST APIs, and modern web infrastructure
- 🛠️ **Developer Tooling & CLI Engineering** — Rust, Python, TypeScript, CLI utilities, multi-repository tooling, build automation, release tooling, and engineering productivity systems
- 🛡️ **Cybersecurity & Observability** — Threat detection, log analysis, security auditing, vulnerability assessment, monitoring, and security-focused developer tools
- 📺 **Digital Signage & Device Platforms** — Content validation, playback testing, device compatibility, production investigation, monitoring, and QA across diverse hardware and operating-system environments

My work sits at the intersection of quality engineering, automation, AI, and software development. I approach products with a QA mindset from the beginning: understanding failure modes, designing for testability, automating repetitive work, and building release confidence into the engineering process.

Through SudarshanTechLabs, I also build products and tools from idea to production, covering architecture, development, testing, CI/CD, release automation, monitoring, and ongoing maintenance.

🌐 [sudarshantechlabs.com](https://sudarshantechlabs.com/) · 💼 [LinkedIn](https://linkedin.com/in/sudarshan-chaudhari) · 🐙 [GitHub](https://github.com/SUDARSHANCHAUDHARI) · ✉️ [sunny.sudarshan@gmail.com](mailto:sunny.sudarshan@gmail.com)
