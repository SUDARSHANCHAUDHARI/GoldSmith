#!/usr/bin/env node
import { existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { PACKAGE_VERSION } from "./version.js";
import { scaffoldFiles, writeScaffold } from "./init/init.js";
import { parsePortfolio } from "./portfolio/manifest.js";
import { runPortfolio } from "./portfolio/run.js";
import { loadConfig, type LoadedConfig } from "./config/load.js";
import { doctor } from "./doctor.js";
import { runCommand } from "./util/exec.js";
import { getDevice } from "./registry/devices.js";
import { AndroidDeviceOps } from "./device/android.js";
import { IosDeviceOps } from "./device/ios.js";
import type { DeviceOps } from "./device/ops.js";
import { capture } from "./capture/capture.js";
import { frameDevice } from "./frame/frame.js";
import { runFlow } from "./engine/maestro.js";
import { probeVideo } from "./engine/ffmpeg.js";
import { previewDevice } from "./preview/preview.js";
import { verifyRaw } from "./verify/verify-raw.js";
import { verifyFramed } from "./verify/verify-framed.js";
import { verifyPreview } from "./verify/verify-preview.js";

export const USAGE = `
goldsmith - open, secure App Store & Play screenshots and previews

  goldsmith init      Scaffold goldsmith.config.yaml + a starter Maestro flow
  goldsmith doctor    Preflight: toolchain, pinned Maestro, devices, flows, secrets
  goldsmith capture   Drive flows and save raw screenshots + a preview clip
  goldsmith frame     Composite raw screenshots into framed, captioned PNGs
  goldsmith preview   Encode the raw preview clip to a store-friendly video
  goldsmith verify    Check captured + framed + preview assets against the spec
  goldsmith all       capture -> frame -> preview -> verify
  goldsmith portfolio Run a stage across many app configs (--manifest <path>)
  goldsmith version   Print the version
  goldsmith help      Show this help

Options
  --config <path>     Config file (default ./goldsmith.config.yaml)
`;

function opt(argv: string[], name: string): string | undefined {
  const i = argv.indexOf(`--${name}`);
  return i === -1 ? undefined : argv[i + 1];
}

function opsFor(key: string): DeviceOps {
  return getDevice(key).platform === "android" ? new AndroidDeviceOps() : new IosDeviceOps();
}

async function captureDevices(cfg: LoadedConfig): Promise<void> {
  for (const key of cfg.devices) {
    const ops = opsFor(key);
    const m = await capture(cfg, key, ops, (flowFile, udid) => runFlow(runCommand, flowFile, udid));
    console.log(
      `captured ${m.screenshots.length} screenshot(s)${m.preview ? " + preview" : ""} for ${key}`,
    );
  }
}

async function frameDevices(cfg: LoadedConfig): Promise<void> {
  for (const key of cfg.devices) {
    for (const loc of cfg.locales) {
      const out = await frameDevice(cfg, key, loc);
      console.log(`framed ${out.length} screenshot(s) for ${key}/${loc}`);
    }
  }
}

async function previewDevices(cfg: LoadedConfig): Promise<void> {
  for (const key of cfg.devices) {
    for (const loc of cfg.locales) {
      const out = await previewDevice(cfg, key, loc);
      console.log(out ? `encoded preview for ${key}/${loc}` : `no preview scene for ${key}`);
    }
  }
}

async function verifyDevices(cfg: LoadedConfig): Promise<boolean> {
  let ok = true;
  let checked = 0;
  for (const key of cfg.devices) {
    const mf = join(cfg.outDir, "raw", key, "manifest.json");
    if (existsSync(mf)) {
      checked++;
      const issues = verifyRaw(JSON.parse(readFileSync(mf, "utf8")));
      if (issues.length === 0) console.log(`ok    ${key}: raw captures valid`);
      else {
        ok = false;
        for (const i of issues) console.log(`FAIL  ${key}: ${i.file} — ${i.problem}`);
      }
    } else {
      console.log(`skip ${key} (no capture yet)`);
    }
    for (const loc of cfg.locales) {
      const fdir = join(cfg.outDir, "screenshots", key, loc);
      if (existsSync(fdir)) {
        const files = readdirSync(fdir)
          .filter((f) => f.endsWith(".png"))
          .map((f) => join(fdir, f));
        if (files.length > 0) {
          checked++;
          const issues = verifyFramed(key, loc, files);
          if (issues.length === 0) console.log(`ok    ${key}/${loc}: framed assets valid`);
          else {
            ok = false;
            for (const i of issues) console.log(`FAIL  ${key}/${loc}: ${i.file} — ${i.problem}`);
          }
        }
      }
      const pv = join(cfg.outDir, "previews", key, loc, "preview.mp4");
      if (existsSync(pv)) {
        checked++;
        const info = await probeVideo(runCommand, pv);
        const issues = verifyPreview(key, info, statSync(pv).size);
        if (issues.length === 0) console.log(`ok    ${key}/${loc}: preview valid`);
        else {
          ok = false;
          for (const i of issues) console.log(`FAIL  ${key}/${loc}: preview — ${i.problem}`);
        }
      }
    }
  }
  console.log(`verified ${checked} asset set(s)`);
  if (checked === 0) {
    console.log(`FAIL  nothing to verify in ${cfg.outDir} (run capture first)`);
    return false;
  }
  return ok;
}

export type Stage = "doctor" | "capture" | "frame" | "preview" | "verify" | "all";
export const STAGES: Stage[] = ["doctor", "capture", "frame", "preview", "verify", "all"];

/** Run one pipeline stage for a single config; returns whether it passed. */
export async function runStage(cfg: LoadedConfig, stage: Stage): Promise<boolean> {
  switch (stage) {
    case "doctor": {
      const report = await doctor(cfg, {
        run: runCommand,
        exists: existsSync,
        nodeVersion: process.versions.node,
      });
      for (const c of report.checks) {
        console.log(`${c.ok ? "ok  " : "FAIL"}  ${c.name}: ${c.detail}`);
      }
      console.log(report.ok ? "doctor: all checks passed" : "doctor: some checks failed");
      return report.ok;
    }
    case "capture":
      await captureDevices(cfg);
      return true;
    case "frame":
      await frameDevices(cfg);
      return true;
    case "preview":
      await previewDevices(cfg);
      return true;
    case "verify":
      return verifyDevices(cfg);
    case "all":
      await captureDevices(cfg);
      await frameDevices(cfg);
      await previewDevices(cfg);
      console.log("\nverify");
      return verifyDevices(cfg);
  }
}

export async function run(argv: string[]): Promise<number> {
  const command = argv[0];
  if (!command || command === "help" || command === "--help") {
    console.log(USAGE);
    return 0;
  }
  if (command === "version" || command === "-v" || command === "--version") {
    console.log(PACKAGE_VERSION);
    return 0;
  }

  if (command === "init") {
    const files = scaffoldFiles({
      appId: opt(argv, "app-id"),
      androidAppPath: opt(argv, "android-app"),
    });
    const res = writeScaffold(process.cwd(), files, argv.includes("--force"), {
      exists: existsSync,
      write: (p, c) => {
        mkdirSync(dirname(p), { recursive: true });
        writeFileSync(p, c);
      },
    });
    for (const w of res.written) console.log(`created  ${w}`);
    for (const s of res.skipped) console.log(`skipped  ${s} (exists; --force to overwrite)`);
    console.log(
      "\nNext: edit goldsmith.config.yaml + .maestro/flows/home.yaml, then run: goldsmith doctor",
    );
    return 0;
  }

  if (command === "portfolio") {
    const stage = (argv[1] && STAGES.includes(argv[1] as Stage) ? argv[1] : "all") as Stage;
    const manifestPath = resolve(process.cwd(), opt(argv, "manifest") ?? "goldsmith.portfolio.yaml");
    const apps = parsePortfolio(readFileSync(manifestPath, "utf8"), manifestPath);
    const { results, ok } = await runPortfolio(apps, async (app) => {
      console.log(`\n=== ${app.name} ===`);
      return runStage(loadConfig(app.config), stage);
    });
    console.log("\n— portfolio summary —");
    for (const r of results) {
      console.log(`${r.ok ? "ok  " : "FAIL"}  ${r.name}${r.error ? ` — ${r.error}` : ""}`);
    }
    console.log(`${results.filter((r) => r.ok).length}/${results.length} apps ok`);
    return ok ? 0 : 1;
  }

  const cfgPath = () => resolve(process.cwd(), opt(argv, "config") ?? "goldsmith.config.yaml");

  if (STAGES.includes(command as Stage)) {
    return (await runStage(loadConfig(cfgPath()), command as Stage)) ? 0 : 1;
  }

  console.error(`Unknown command "${command}"\n${USAGE}`);
  return 1;
}

// Resolve symlinks: the npm `bin` shim invokes us through a link, not the real path.
export function isInvokedDirectly(argv1: string | undefined, moduleUrl: string): boolean {
  if (!argv1) return false;
  try {
    return realpathSync(argv1) === realpathSync(fileURLToPath(moduleUrl));
  } catch {
    return false;
  }
}

if (isInvokedDirectly(process.argv[1], import.meta.url)) {
  run(process.argv.slice(2))
    .then((code) => process.exit(code))
    .catch((err) => {
      console.error(`\n${err instanceof Error ? err.message : err}\n`);
      process.exit(1);
    });
}
