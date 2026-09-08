import { readFileSync } from "node:fs";

export interface PngInfo {
  width: number;
  height: number;
  hasAlpha: boolean;
}

// PNG: 8-byte signature, then the IHDR chunk. Width/height are big-endian u32
// at offsets 16/20; the color-type byte is at offset 25 (2=RGB, 6=RGBA,
// 0=gray, 4=gray+alpha, 3=palette).
export function pngInfo(path: string): PngInfo {
  const b = readFileSync(path);
  if (b.length < 26 || b.readUInt32BE(0) !== 0x89504e47) {
    throw new Error(`${path} is not a PNG`);
  }
  const width = b.readUInt32BE(16);
  const height = b.readUInt32BE(20);
  const colorType = b.readUInt8(25);
  const hasAlpha = colorType === 4 || colorType === 6;
  return { width, height, hasAlpha };
}
