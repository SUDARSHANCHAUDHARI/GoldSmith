import { spawn } from "node:child_process";

export interface ExecResult {
  code: number;
  stdout: string;
  stderr: string;
}

/** Throw with the command's own diagnostics when it exits non-zero. */
export async function must(what: string, p: Promise<ExecResult>): Promise<ExecResult> {
  const r = await p;
  if (r.code !== 0) {
    const why = r.stderr.trim() || r.stdout.trim() || "no output";
    throw new Error(`${what} failed (exit ${r.code}): ${why}`);
  }
  return r;
}

export function runCommand(
  cmd: string,
  args: string[],
  opts: { env?: Record<string, string> } = {},
): Promise<ExecResult> {
  return new Promise((resolvePromise) => {
    const child = spawn(cmd, args, { env: { ...process.env, ...opts.env } });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (d) => (stdout += d));
    child.stderr.on("data", (d) => (stderr += d));
    child.on("error", (e) => resolvePromise({ code: 127, stdout, stderr: String(e) }));
    child.on("close", (code) => resolvePromise({ code: code ?? 0, stdout, stderr }));
  });
}
