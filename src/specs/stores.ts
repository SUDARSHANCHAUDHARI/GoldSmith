import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { getDevice } from "../registry/devices.js";

export type Store = "appstore" | "play";

export interface PreviewSpec {
  fps: number;
  minSeconds: number;
  maxSeconds: number;
  videoBitrate: string;
  maxBytes: number;
  pixelFormat: string;
}

export interface StoreSpec {
  store: Store;
  screenshot: { w: number; h: number };
  allowAlpha: boolean;
  preview: PreviewSpec | null;
}

type StoreTable = Record<Store, { allowAlpha: boolean; preview: PreviewSpec | null }>;

function loadTable(): StoreTable {
  const file = fileURLToPath(new URL("./stores.json", import.meta.url));
  return JSON.parse(readFileSync(file, "utf8"));
}

const STORES = loadTable();

export function specFor(deviceKey: string): StoreSpec {
  const device = getDevice(deviceKey);
  const store: Store = device.platform === "ios" ? "appstore" : "play";
  const base = STORES[store];
  return {
    store,
    screenshot: { w: device.screenshot.w, h: device.screenshot.h },
    allowAlpha: base.allowAlpha,
    preview: base.preview,
  };
}
