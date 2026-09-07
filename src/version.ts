import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

export const NODE_MIN = "20.12.0";

function readVersion(): string {
  const pkg = new URL("../package.json", import.meta.url);
  return JSON.parse(readFileSync(fileURLToPath(pkg), "utf8")).version as string;
}

export const PACKAGE_VERSION = readVersion();
