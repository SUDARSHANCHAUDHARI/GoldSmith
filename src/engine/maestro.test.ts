import { describe, it, expect } from "vitest";
import {
  parseMaestroVersion,
  checkMaestro,
  runFlow,
  maestroFlowArgs,
  MAESTRO_PINNED_VERSION,
  MAESTRO_SAFE_ENV,
} from "./maestro.js";
import type { ExecResult } from "../util/exec.js";

const fakeRun =
  (out: string, code = 0) =>
  async (): Promise<ExecResult> => ({ code, stdout: out, stderr: "" });

describe("maestro engine", () => {
  it("parses the version out of noisy stdout", () => {
    expect(parseMaestroVersion("banner...\n2.10.0\n")).toBe("2.10.0");
  });
  it("returns null when no version line is present", () => {
    expect(parseMaestroVersion("no version here")).toBeNull();
  });
  it("reports a match when the installed version equals the pin", async () => {
    const r = await checkMaestro(fakeRun("2.10.0"));
    expect(r.ok).toBe(true);
    expect(r.matches).toBe(true);
    expect(r.pinned).toBe(MAESTRO_PINNED_VERSION);
  });
  it("reports a mismatch when versions differ", async () => {
    const r = await checkMaestro(fakeRun("2.9.0"));
    expect(r.matches).toBe(false);
  });
  it("reports not-ok when maestro is absent (code 127)", async () => {
    const r = await checkMaestro(fakeRun("", 127));
    expect(r.ok).toBe(false);
  });
  it("exposes the analytics-off env", () => {
    expect(MAESTRO_SAFE_ENV.MAESTRO_CLI_NO_ANALYTICS).toBe("1");
  });
});

describe("runFlow", () => {
  it("builds args as: --device <udid> test <flow>", () => {
    expect(maestroFlowArgs("/f/home.yaml", "emulator-5554")).toEqual([
      "--device",
      "emulator-5554",
      "test",
      "/f/home.yaml",
    ]);
  });
  it("reports ok on exit 0 and disables analytics", async () => {
    let seenEnv: Record<string, string> | undefined;
    const run = async (_c: string, _a: string[], opts?: { env?: Record<string, string> }) => {
      seenEnv = opts?.env;
      return { code: 0, stdout: "Flow passed", stderr: "" };
    };
    const r = await runFlow(run, "/f/home.yaml", "emulator-5554");
    expect(r.ok).toBe(true);
    expect(seenEnv?.MAESTRO_CLI_NO_ANALYTICS).toBe("1");
  });
  it("reports not-ok on a non-zero exit", async () => {
    const run = async () => ({ code: 1, stdout: "", stderr: "Flow failed" });
    expect((await runFlow(run, "/f/home.yaml", "emulator-5554")).ok).toBe(false);
  });
});
