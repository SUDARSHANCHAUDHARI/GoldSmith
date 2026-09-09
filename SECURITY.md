# Security

goldsmith is built to a strict security posture. This document states the
guarantees and the current known exceptions.

## Guarantees

### 1. Supply chain — auditable, pinned, minimal
- Every dependency is pinned to an EXACT version (no `^`/`~`). Installs use
  `npm ci` against the committed `package-lock.json`.
- Runtime dependencies are minimal: `yaml`, `zod`, and `@napi-rs/canvas`. All
  are source-available and exactly pinned. `@napi-rs/canvas` is a native (N-API)
  drawing library used only to composite framed screenshots — it does no network
  or device I/O. The runtime dependency tree is audit-clean (`npm audit
  --omit=dev` reports 0 vulnerabilities).
- The app driver is **Maestro** (Apache-2.0), invoked as an external CLI. Its
  version is pinned (`2.10.0`) and checked by `goldsmith doctor`. No proprietary
  driving binaries are bundled (this is the deliberate departure from argent,
  whose `simulator-server` / `ax-service` binaries are closed and licensed for
  project use only).
- Maestro analytics are disabled on every invocation via
  `MAESTRO_CLI_NO_ANALYTICS=1` and `MAESTRO_CLI_ANALYSIS_NOTIFICATION_DISABLED=true`.

### 2. Never leak secrets
- `src/security/secret-guard.ts` refuses to resolve or read secret-bearing
  paths: `*.jks`, `*.keystore`, `keystore.properties`, `signing.properties`,
  `local.properties`, `google-services*.json`, `.env` / `.env.*` (except
  `.env.example`), `*.pem`, and anything under `~/.ssh` or `~/.aws`.
- Config content is scanned for embedded secrets (PEM private-key blocks, AWS
  access-key ids, Google API keys, GitHub tokens) before use.
- These checks run in `goldsmith doctor` and again before any path is used by a
  later pipeline stage.

### 3. No exposed server (studio)
- The studio is a **static, self-contained HTML export** (Phase 4). goldsmith
  runs no localhost server, removing the loopback / arbitrary-file-read / CSP
  attack surface entirely.

### 4. Config is data, not code
- Config is declarative YAML validated by a Zod schema. There is no `eval`, no
  `jiti`, no executable config. A malformed or hostile config can only fail
  validation — it can never execute code.

## Known exceptions

- **Dev-only `npm audit` findings.** The test toolchain (`vitest` → `vite` →
  `esbuild`, and `tsx`) carries advisories that npm rolls up to high/critical.
  These are **dev dependencies only** — they are absent from the runtime
  dependency tree (`npm ls --omit=dev` is clean) — and the underlying advisories
  (Vite dev-server / Vitest UI server) require running services goldsmith never
  starts. Fully clearing them requires a breaking `vitest` 3.x upgrade, tracked
  as separate hygiene work. The shipped runtime (`yaml`, `zod`) is audit-clean.

## Reporting

Report suspected vulnerabilities privately to SudarshanTechLabs rather than via a
public issue.
