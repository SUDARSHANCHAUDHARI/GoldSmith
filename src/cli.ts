#!/usr/bin/env node
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { PACKAGE_VERSION } from "./version.js";
import { loadConfig } from "./config/load.js";
import { doctor } from "./doctor.js";
import { runCommand } from "./util/exec.js";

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
  if (!command || command === "help" || command === "--help") {
    console.log(USAGE);
    return 0;
  }
  if (command === "version" || command === "-v" || command === "--version") {
    console.log(PACKAGE_VERSION);
    return 0;
  }

  if (command === "doctor") {
    const path = resolve(process.cwd(), opt(argv, "config") ?? "goldsmith.config.yaml");
    const cfg = loadConfig(path);
    const report = await doctor(cfg, {
      run: runCommand,
      exists: existsSync,
      nodeVersion: process.versions.node,
    });
    for (const c of report.checks) console.log(`${c.ok ? "ok  " : "FAIL"}  ${c.name}: ${c.detail}`);
    console.log(report.ok ? "\ndoctor: all checks passed" : "\ndoctor: some checks failed");
    return report.ok ? 0 : 1;
  }

  console.error(`Unknown command "${command}"\n${USAGE}`);
  return 1;
}

const invokedDirectly =
  process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href;
if (invokedDirectly) {
  run(process.argv.slice(2))
    .then((code) => process.exit(code))
    .catch((err) => {
      console.error(`\n${err instanceof Error ? err.message : err}\n`);
      process.exit(1);
    });
}
