import type { ExecResult } from "../util/exec.js";

export const MAESTRO_PINNED_VERSION = "2.10.0";

export const MAESTRO_SAFE_ENV = {
  MAESTRO_CLI_NO_ANALYTICS: "1",
  MAESTRO_CLI_ANALYSIS_NOTIFICATION_DISABLED: "true",
} as const;

export type RunFn = (
  cmd: string,
  args: string[],
  opts?: { env?: Record<string, string> },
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
