// Copies the data-driven registry tables into dist/ after tsc (tsc does not
// copy .json files). Keeps the JSON siblings of their compiled loaders.
import { copyFileSync, mkdirSync } from "node:fs";

const files = [
  ["src/registry/devices.json", "dist/registry/devices.json"],
  ["src/specs/stores.json", "dist/specs/stores.json"],
];

for (const [from, to] of files) {
  mkdirSync(to.slice(0, to.lastIndexOf("/")), { recursive: true });
  copyFileSync(from, to);
}
console.log(`copied ${files.length} data files into dist/`);
