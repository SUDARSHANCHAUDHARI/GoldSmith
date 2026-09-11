# goldsmith Portfolio Mode — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `goldsmith portfolio <stage>` runs a chosen pipeline stage across many app configs listed in a declarative manifest, continuing past per-app failures and printing a summary — the multi-app workflow for a 20+ app portfolio.

**Architecture:** A declarative `goldsmith.portfolio.yaml` lists apps (name + path to each app's `goldsmith.config.yaml`). A pure parser validates it. The per-stage work already lives in the CLI's `captureDevices` / `frameDevices` / `previewDevices` / `verifyDevices` helpers; this extracts a single `runStage(cfg, stage)` dispatcher (behavior-preserving) reused by both the single-config commands and the portfolio runner. The runner loads each app's config, runs the stage, catches per-app errors, and aggregates results.

**Tech Stack:** TypeScript/Node 20+. No new npm dependencies (reuses `yaml` + `zod`).

**Spec:** `docs/superpowers/specs/2026-09-07-goldsmith-design.md` (portfolio mode was the spec's deferred multi-app feature).

## Global Constraints

(Inherited.) Node ≥ 20.12; exact pins; declarative YAML config (no eval); `.js` import specifiers; secret-guard applies to every loaded config (already enforced by `loadConfig`).

## Design decisions

- **Manifest shape:** `apps` is a list of `{ name?, config }`; `config` is a path (resolved against the manifest file) to that app's `goldsmith.config.yaml`. `name` defaults to the config's parent directory name. Default manifest path: `./goldsmith.portfolio.yaml`.
- **Stages:** `doctor | capture | frame | preview | verify | all` (default `all`).
- **Failure handling:** a per-app error (bad config, failed flow, verify fail) is caught, recorded as a failure for that app, and the run continues to the next app. Exit code is non-zero if any app failed. This is essential at 20-app scale — one broken app must not abort the batch.
- **Output isolation:** each app's assets land under its own config's `outDir` (already relative to that config), so apps never collide.

---

### Task 1: Portfolio manifest schema + parser (pure)

**Files:**
- Create: `src/portfolio/manifest.ts`
- Test: `src/portfolio/manifest.test.ts`

**Interfaces:**
- Produces:
  - `interface PortfolioApp { name: string; config: string }` (config = absolute path)
  - `parsePortfolio(yamlText: string, manifestPath: string): PortfolioApp[]` — validates with Zod, resolves each `config` against the manifest's directory, and derives `name` from the config's parent dir when omitted. Throws a readable error on invalid YAML/shape.

- [ ] **Step 1: Write the failing test `src/portfolio/manifest.test.ts`**

```ts
import { describe, it, expect } from "vitest";
import { parsePortfolio } from "./manifest.js";

const mpath = "/repos/goldsmith.portfolio.yaml";

describe("parsePortfolio", () => {
  it("resolves config paths against the manifest dir and keeps names", () => {
    const apps = parsePortfolio(
      "apps:\n  - name: Water\n    config: ../Water/goldsmith.config.yaml\n",
      mpath,
    );
    expect(apps).toEqual([{ name: "Water", config: "/Water/goldsmith.config.yaml" }]);
  });
  it("derives the name from the config's parent dir when omitted", () => {
    const apps = parsePortfolio("apps:\n  - config: ./HydraTrack/goldsmith.config.yaml\n", mpath);
    expect(apps[0].name).toBe("HydraTrack");
  });
  it("rejects an empty apps list", () => {
    expect(() => parsePortfolio("apps: []\n", mpath)).toThrow(/apps/i);
  });
  it("rejects invalid YAML", () => {
    expect(() => parsePortfolio(":\n  bad", mpath)).toThrow();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/portfolio/manifest.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement `src/portfolio/manifest.ts`**

```ts
import { basename, dirname, resolve } from "node:path";
import { parse } from "yaml";
import { z } from "zod";

export interface PortfolioApp {
  name: string;
  config: string;
}

const Schema = z
  .object({
    apps: z
      .array(z.object({ name: z.string().min(1).optional(), config: z.string().min(1) }))
      .min(1),
  })
  .strict();

export function parsePortfolio(yamlText: string, manifestPath: string): PortfolioApp[] {
  let parsed: unknown;
  try {
    parsed = parse(yamlText);
  } catch (e) {
    throw new Error(`Portfolio manifest is not valid YAML: ${(e as Error).message}`);
  }
  const r = Schema.safeParse(parsed);
  if (!r.success) {
    throw new Error(`Portfolio manifest invalid: ${r.error.issues.map((i) => i.message).join("; ")}`);
  }
  const root = dirname(resolve(manifestPath));
  return r.data.apps.map((a) => {
    const config = resolve(root, a.config);
    return { name: a.name ?? basename(dirname(config)), config };
  });
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/portfolio/manifest.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/portfolio/manifest.ts src/portfolio/manifest.test.ts
git commit -m "feat: portfolio manifest schema + parser"
```

---

### Task 2: Extract a reusable `runStage(cfg, stage)` in the CLI

**Files:**
- Modify: `src/cli.ts`
- Test: `src/cli.test.ts` (existing tests must still pass; add one asserting the stage list)

**Interfaces:**
- Produces (exported for reuse + test):
  - `type Stage = "doctor" | "capture" | "frame" | "preview" | "verify" | "all"`
  - `const STAGES: Stage[]`
  - `runStage(cfg: LoadedConfig, stage: Stage): Promise<boolean>` — runs the stage for one config, returns `ok` (true unless verify/doctor failed). `doctor` builds the real `DoctorEnv` and returns its `ok`.

- [ ] **Step 1: Read `src/cli.ts`** (gate) and refactor: introduce `STAGES`, `Stage`, and `runStage`, then make the existing `capture`/`frame`/`preview`/`verify`/`all` command branches delegate to `runStage`. `doctor` moves into `runStage` too (printing its checks). Behavior is unchanged.

```ts
export type Stage = "doctor" | "capture" | "frame" | "preview" | "verify" | "all";
export const STAGES: Stage[] = ["doctor", "capture", "frame", "preview", "verify", "all"];

export async function runStage(cfg: LoadedConfig, stage: Stage): Promise<boolean> {
  switch (stage) {
    case "doctor": {
      const report = await doctor(cfg, { run: runCommand, exists: existsSync, nodeVersion: process.versions.node });
      for (const c of report.checks) console.log(`${c.ok ? "ok  " : "FAIL"}  ${c.name}: ${c.detail}`);
      return report.ok;
    }
    case "capture": await captureDevices(cfg); return true;
    case "frame": await frameDevices(cfg); return true;
    case "preview": await previewDevices(cfg); return true;
    case "verify": return verifyDevices(cfg);
    case "all":
      await captureDevices(cfg);
      await frameDevices(cfg);
      await previewDevices(cfg);
      console.log("\nverify");
      return verifyDevices(cfg);
  }
}
```
Then the command branches for those six become:
```ts
if (STAGES.includes(command as Stage)) {
  const ok = await runStage(loadConfig(cfgPath()), command as Stage);
  return ok ? 0 : 1;
}
```
(Keep `init`, `version`, `help` as they are.)

- [ ] **Step 2: Append a test to `src/cli.test.ts`**

```ts
import { STAGES } from "./cli.js";
it("exposes the pipeline stages", () => {
  expect(STAGES).toContain("all");
  expect(STAGES).toContain("doctor");
});
```

- [ ] **Step 3: Run the full suite**

Run: `npm run test`
Expected: PASS — existing command behavior unchanged, new export present.

- [ ] **Step 4: Commit**

```bash
git add src/cli.ts src/cli.test.ts
git commit -m "refactor: extract runStage(cfg, stage) for reuse by portfolio"
```

---

### Task 3: Portfolio runner + `portfolio` command

**Files:**
- Create: `src/portfolio/run.ts`
- Modify: `src/cli.ts`
- Test: `src/portfolio/run.test.ts`, `src/cli.test.ts` (usage)

**Interfaces:**
- `src/portfolio/run.ts`:
  - `interface AppResult { name: string; ok: boolean; error?: string }`
  - `type AppRunner = (app: PortfolioApp) => Promise<boolean>`
  - `runPortfolio(apps: PortfolioApp[], run: AppRunner): Promise<{ results: AppResult[]; ok: boolean }>` — runs each app, catches errors (records `ok:false` + message), continues, returns aggregate `ok` (true only if all passed).
- `src/cli.ts`: `portfolio <stage>` command — reads `--manifest` (default `./goldsmith.portfolio.yaml`), `parsePortfolio`, then `runPortfolio` with an `AppRunner` that `loadConfig(app.config)` + `runStage(cfg, stage)`. Prints a per-app line + a summary; exit 1 if any failed.

- [ ] **Step 1: Write the failing test `src/portfolio/run.test.ts`**

```ts
import { describe, it, expect } from "vitest";
import { runPortfolio } from "./run.js";
import type { PortfolioApp } from "./manifest.js";

const apps: PortfolioApp[] = [
  { name: "A", config: "/a.yaml" },
  { name: "B", config: "/b.yaml" },
  { name: "C", config: "/c.yaml" },
];

describe("runPortfolio", () => {
  it("runs every app and aggregates ok when all pass", async () => {
    const r = await runPortfolio(apps, async () => true);
    expect(r.ok).toBe(true);
    expect(r.results).toHaveLength(3);
  });
  it("continues past a throwing app and records the failure", async () => {
    const r = await runPortfolio(apps, async (a) => {
      if (a.name === "B") throw new Error("boom");
      return true;
    });
    expect(r.ok).toBe(false);
    expect(r.results.find((x) => x.name === "B")?.error).toMatch(/boom/);
    expect(r.results.filter((x) => x.ok)).toHaveLength(2); // A and C still ran
  });
  it("marks an app failed when the runner returns false", async () => {
    const r = await runPortfolio(apps, async (a) => a.name !== "C");
    expect(r.results.find((x) => x.name === "C")?.ok).toBe(false);
    expect(r.ok).toBe(false);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/portfolio/run.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement `src/portfolio/run.ts`**

```ts
import type { PortfolioApp } from "./manifest.js";

export interface AppResult {
  name: string;
  ok: boolean;
  error?: string;
}
export type AppRunner = (app: PortfolioApp) => Promise<boolean>;

export async function runPortfolio(
  apps: PortfolioApp[],
  run: AppRunner,
): Promise<{ results: AppResult[]; ok: boolean }> {
  const results: AppResult[] = [];
  for (const app of apps) {
    try {
      results.push({ name: app.name, ok: await run(app) });
    } catch (e) {
      results.push({ name: app.name, ok: false, error: e instanceof Error ? e.message : String(e) });
    }
  }
  return { results, ok: results.every((r) => r.ok) };
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/portfolio/run.test.ts`
Expected: PASS.

- [ ] **Step 5: Wire the `portfolio` command in `src/cli.ts`** — add imports (`parsePortfolio`, `runPortfolio`), a USAGE line, and the branch (place before the single-config command handling):

```ts
if (command === "portfolio") {
  const stage = (argv[1] && STAGES.includes(argv[1] as Stage) ? argv[1] : "all") as Stage;
  const manifestPath = resolve(process.cwd(), opt(argv, "manifest") ?? "goldsmith.portfolio.yaml");
  const apps = parsePortfolio(readFileSync(manifestPath, "utf8"), manifestPath);
  const { results, ok } = await runPortfolio(apps, async (app) => {
    console.log(`\n=== ${app.name} ===`);
    return runStage(loadConfig(app.config), stage);
  });
  console.log("\n— portfolio summary —");
  for (const r of results) console.log(`${r.ok ? "ok  " : "FAIL"}  ${r.name}${r.error ? ` — ${r.error}` : ""}`);
  console.log(`${results.filter((r) => r.ok).length}/${results.length} apps ok`);
  return ok ? 0 : 1;
}
```
Add USAGE line: `  goldsmith portfolio Run a stage across many app configs (--manifest <path>)`.

- [ ] **Step 6: Append a usage test to `src/cli.test.ts`**

```ts
it("lists portfolio in usage", async () => {
  await run(["help"]);
  expect(USAGE).toMatch(/goldsmith portfolio/);
});
```

- [ ] **Step 7: Full suite + typecheck + build**

Run: `npm run test && npm run typecheck && npm run build`
Expected: all PASS, `dist/` emitted.

- [ ] **Step 8: Commit**

```bash
git add src/portfolio/run.ts src/portfolio/run.test.ts src/cli.ts src/cli.test.ts
git commit -m "feat: portfolio runner + goldsmith portfolio command"
```

---

### Task 4: Real smoke + docs

**Files:**
- Modify: `README.md` (document portfolio mode)

- [ ] **Step 1: Scaffold two throwaway app dirs** with `goldsmith init` (`/tmp/gs-pf/appA`, `/tmp/gs-pf/appB`), and a manifest `/tmp/gs-pf/goldsmith.portfolio.yaml` listing both configs.

- [ ] **Step 2: Run `goldsmith portfolio doctor`**

Run: `node dist/cli.js portfolio doctor --manifest /tmp/gs-pf/goldsmith.portfolio.yaml`
Expected: both apps run, a per-app section + a summary line (`2/2` or the real ok/fail counts); a broken app in the manifest does not abort the other.

- [ ] **Step 3: Document portfolio mode in `README.md`** (manifest format + `goldsmith portfolio <stage>`).

- [ ] **Step 4: Commit**, then hand off to `finishing-a-development-branch`.

---

## Self-Review

**1. Coverage:** manifest parse (Task 1), reusable stage dispatch (Task 2), continue-on-error runner + command (Task 3), real smoke + docs (Task 4). ✅
**2. Placeholder scan:** Task 2/3 CLI edits are shown as literal code against the existing helper structure; every new unit has full code. No vague error handling. ✅
**3. Type consistency:** `PortfolioApp` (Task 1) consumed by `runPortfolio` (Task 3) + the CLI runner. `Stage`/`STAGES`/`runStage` defined in Task 2, reused in Task 3. `AppRunner`/`AppResult` internal to Task 3. ✅

**Deferred:** parallel per-app execution (v1 is sequential — simpler, and Maestro/emulator contention makes parallel risky); portfolio-level HTML report; glob-based app discovery (explicit manifest only for v1).
