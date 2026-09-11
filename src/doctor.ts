import { join } from "node:path";
import type { LoadedConfig } from "./config/load.js";
import { checkMaestro, type RunFn } from "./engine/maestro.js";
import { getDevice } from "./registry/devices.js";
import { NODE_MIN } from "./version.js";

export interface DoctorCheck {
  name: string;
  ok: boolean;
  detail: string;
}
export interface DoctorReport {
  ok: boolean;
  checks: DoctorCheck[];
}
export interface DoctorEnv {
  run: RunFn;
  exists: (p: string) => boolean;
  nodeVersion: string;
}

export function flowFileFor(cfg: LoadedConfig, flow: string): string {
  return join(cfg.flowsDir, `${flow}.yaml`);
}

function cmp(a: string, b: string): number {
  const pa = a.split(".").map(Number);
  const pb = b.split(".").map(Number);
  for (let i = 0; i < 3; i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d) return d;
  }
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
  checks.push({
    name: "node version",
    ok: nodeOk,
    detail: `${env.nodeVersion} (need >= ${NODE_MIN})`,
  });

  const m = await checkMaestro(env.run);
  checks.push({
    name: "maestro version",
    ok: m.ok && m.matches,
    detail: m.version ? `${m.version} (pinned ${m.pinned})` : "maestro not found",
  });

  const ff = await env.run("ffmpeg", ["-version"]);
  checks.push({
    name: "ffmpeg",
    ok: ff.code === 0,
    detail: ff.code === 0 ? "present" : "ffmpeg not found (needed for preview encode)",
  });

  if (cfg.devices.some((d) => getDevice(d).platform === "ios")) {
    const sc = await env.run("xcrun", ["simctl", "help"]);
    checks.push({
      name: "simctl",
      ok: sc.code === 0,
      detail: sc.code === 0 ? "present" : "xcrun simctl not found (needed for iOS capture)",
    });
  }

  for (const flow of flowsOf(cfg)) {
    const f = flowFileFor(cfg, flow);
    checks.push({ name: `flow ${flow}`, ok: env.exists(f), detail: f });
  }

  if (cfg.android) {
    checks.push({ name: "android app", ok: env.exists(cfg.android.appPath), detail: cfg.android.appPath });
  }
  if (cfg.ios) {
    checks.push({ name: "ios app", ok: env.exists(cfg.ios.appPath), detail: cfg.ios.appPath });
  }

  return { ok: checks.every((c) => c.ok), checks };
}
