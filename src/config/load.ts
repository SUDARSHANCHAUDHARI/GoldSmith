import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, resolve } from "node:path";
import { parse } from "yaml";
import { ConfigSchema, type Scene, type Theme } from "./schema.js";
import { assertSafePath, scanContent, SecretPathError } from "../security/secret-guard.js";

export interface LoadedConfig {
  configPath: string;
  root: string;
  devices: string[];
  locales: string[];
  appearance: "light" | "dark";
  flowsDir: string;
  outDir: string;
  theme: Theme;
  android?: { appPath: string; applicationId: string };
  ios?: { appPath: string; bundleId: string };
  scenes: Scene[];
}

export function loadConfig(path: string, opts: { overrideAppPath?: string } = {}): LoadedConfig {
  const configPath = resolve(path);
  assertSafePath(configPath);

  const text = readFileSync(configPath, "utf8");
  const contentHits = scanContent(text, configPath);
  if (contentHits.length) {
    throw new Error(`Config appears to contain a secret: ${contentHits[0].detail}`);
  }

  let parsed: unknown;
  try {
    parsed = parse(text);
  } catch (e) {
    throw new Error(`Config is not valid YAML: ${(e as Error).message}`);
  }

  const r = ConfigSchema.safeParse(parsed);
  if (!r.success) {
    const detail = r.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    throw new Error(`Config validation failed: ${detail}`);
  }
  const cfg = r.data;

  const root = dirname(configPath);
  const resolveSafe = (p: string) => {
    const abs = p.startsWith("~/") ? resolve(homedir(), p.slice(2)) : resolve(root, p);
    assertSafePath(abs);
    return abs;
  };

  try {
    const android = cfg.android
      ? { ...cfg.android, appPath: resolveSafe(opts.overrideAppPath ?? cfg.android.appPath) }
      : undefined;
    const ios = cfg.ios ? { ...cfg.ios, appPath: resolveSafe(cfg.ios.appPath) } : undefined;
    return {
      configPath,
      root,
      devices: cfg.devices,
      locales: cfg.locales,
      appearance: cfg.appearance,
      flowsDir: resolve(root, cfg.flowsDir),
      outDir: resolve(root, cfg.outDir),
      theme: cfg.theme,
      android,
      ios,
      scenes: cfg.scenes,
    };
  } catch (e) {
    if (e instanceof SecretPathError) {
      throw new Error(`Refusing a secret-bearing path in config: ${e.path}`);
    }
    throw e;
  }
}
