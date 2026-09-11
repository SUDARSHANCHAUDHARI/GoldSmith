import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { LoadedConfig } from "../config/load.js";
import type { DeviceOps } from "../device/ops.js";
import type { FlowResult } from "../engine/maestro.js";
import { getDevice } from "../registry/devices.js";

export interface CaptureManifest {
  device: string;
  udid: string;
  capturedAt: string;
  screenshots: { sceneId: string; file: string }[];
  preview: { sceneId: string; clip: string } | null;
}

export type FlowRunner = (flowFile: string, udid: string) => Promise<FlowResult>;

export function flowFileFor(cfg: LoadedConfig, flow: string): string {
  return join(cfg.flowsDir, `${flow}.yaml`);
}

export async function capture(
  cfg: LoadedConfig,
  deviceKey: string,
  ops: DeviceOps,
  runFlow: FlowRunner,
): Promise<CaptureManifest> {
  const spec = getDevice(deviceKey);
  const app =
    spec.platform === "android"
      ? cfg.android && { path: cfg.android.appPath, id: cfg.android.applicationId }
      : cfg.ios && { path: cfg.ios.appPath, id: cfg.ios.bundleId };
  if (!app) throw new Error(`Device "${deviceKey}" needs the config's ${spec.platform} block.`);

  const udid = await ops.resolveUdid(deviceKey);
  const rawDir = join(cfg.outDir, "raw", deviceKey);
  mkdirSync(rawDir, { recursive: true });

  await ops.prepare(deviceKey, udid, cfg.appearance);
  await ops.installApp(udid, app.path, app.id);

  const manifest: CaptureManifest = {
    device: deviceKey,
    udid,
    capturedAt: new Date().toISOString(),
    screenshots: [],
    preview: null,
  };

  const run = async (flow: string) => {
    const r = await runFlow(flowFileFor(cfg, flow), udid);
    if (!r.ok) throw new Error(`Flow "${flow}" failed on ${deviceKey}: ${r.output}`);
  };

  for (const scene of cfg.scenes) {
    if (scene.kind !== "screenshot") continue;
    await run(scene.flow);
    await ops.pinStatusBar(deviceKey, udid);
    const file = join(rawDir, `${scene.id}.png`);
    await ops.screenshot(udid, file);
    manifest.screenshots.push({ sceneId: scene.id, file });
  }

  const preview = cfg.scenes.find((s) => s.kind === "preview");
  if (preview && preview.kind === "preview") {
    const clip = join(rawDir, `${preview.id}.mp4`);
    await ops.pinStatusBar(deviceKey, udid);
    await ops.recordWhile(udid, clip, async () => {
      for (const seg of preview.segments) await run(seg.flow);
    });
    manifest.preview = { sceneId: preview.id, clip };
  }

  writeFileSync(join(rawDir, "manifest.json"), JSON.stringify(manifest, null, 2));
  return manifest;
}
