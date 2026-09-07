import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

export type Platform = "ios" | "android";
export type DeviceClass = "phone" | "tablet";

export interface DeviceSpec {
  key: string;
  platform: Platform;
  class: DeviceClass;
  label: string;
  simulatorName?: string;
  avdDeviceNames?: string[];
  native: { w: number; h: number } | null;
  screenshot: { w: number; h: number };
  bezel: string;
}

// The table is read from its sibling JSON (data, not code). The copy-data build
// step keeps devices.json next to the compiled loader in dist/.
function loadTable(): Record<string, Omit<DeviceSpec, "key">> {
  const file = fileURLToPath(new URL("./devices.json", import.meta.url));
  return JSON.parse(readFileSync(file, "utf8"));
}

const DEVICES: Record<string, DeviceSpec> = Object.fromEntries(
  Object.entries(loadTable()).map(([key, v]) => [key, { key, ...v }]),
);

export const KNOWN_DEVICE_KEYS = Object.keys(DEVICES);

export function getDevice(key: string): DeviceSpec {
  const d = DEVICES[key];
  if (!d) throw new Error(`Unknown device key "${key}". Known: ${KNOWN_DEVICE_KEYS.join(", ")}`);
  return d;
}

export function listDevices(): DeviceSpec[] {
  return Object.values(DEVICES);
}
