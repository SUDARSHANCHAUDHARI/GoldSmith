import { createCanvas, loadImage, GlobalFonts, type SKRSContext2D } from "@napi-rs/canvas";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { computeLayout } from "./layout.js";
import { wrapLines } from "./wrap.js";
import { pngEncodeRgb } from "../util/png-encode.js";
import type { Theme } from "../config/schema.js";

export interface ComposeText {
  headline?: string;
  subhead?: string;
}

// Register the bundled Inter weights (SIL OFL). If they are missing, fall back
// to a system sans so rendering still works; tests assert size/alpha, not glyphs.
function registerFont(file: string, family: string): string | null {
  try {
    const p = fileURLToPath(new URL(`../../assets/fonts/${file}`, import.meta.url));
    if (existsSync(p) && GlobalFonts.registerFromPath(p, family)) return family;
  } catch {
    /* fall through to system */
  }
  return null;
}

const HEAD_FAMILY = registerFont("Inter-SemiBold.ttf", "GoldsmithHead") ?? "sans-serif";
const BODY_FAMILY = registerFont("Inter-Regular.ttf", "GoldsmithBody") ?? "sans-serif";

function applyBackground(ctx: SKRSContext2D, bg: string, w: number, h: number): void {
  const grad = bg.match(
    /linear-gradient\([^,]+,\s*(#[0-9a-fA-F]{3,8})\s*,\s*(#[0-9a-fA-F]{3,8})\s*\)/,
  );
  if (grad) {
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, grad[1]);
    g.addColorStop(1, grad[2]);
    ctx.fillStyle = g;
  } else {
    ctx.fillStyle = bg;
  }
  ctx.fillRect(0, 0, w, h);
}

function roundedPath(
  ctx: SKRSContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Draw a neutral vector device frame around the screen rect: a dark rounded
 * body slightly larger than the screen, plus a subtle top-center camera pill
 * on phone-aspect screens. Not a literal iPhone/Pixel — no bundled art.
 */
function drawBezel(ctx: SKRSContext2D, screen: Rect, screenCorner: number, canvasW: number): void {
  const bezelW = Math.round(canvasW * 0.016);
  const frame = {
    x: screen.x - bezelW,
    y: screen.y - bezelW,
    w: screen.w + bezelW * 2,
    h: screen.h + bezelW * 2,
  };
  ctx.save();
  ctx.shadowColor = "rgba(0,0,0,0.28)";
  ctx.shadowBlur = Math.round(canvasW * 0.025);
  ctx.shadowOffsetY = Math.round(canvasW * 0.012);
  roundedPath(ctx, frame.x, frame.y, frame.w, frame.h, screenCorner + bezelW);
  ctx.fillStyle = "#0b0b0f";
  ctx.fill();
  ctx.restore();

  // Camera "island" hint on phone-aspect screens only (tablets skip it).
  if (screen.w / screen.h < 0.6) {
    const iw = Math.round(screen.w * 0.3);
    const ih = Math.round(screen.w * 0.05);
    const ix = screen.x + (screen.w - iw) / 2;
    const iy = screen.y + Math.round(screen.h * 0.018);
    ctx.save();
    ctx.fillStyle = "#000";
    roundedPath(ctx, ix, iy, iw, ih, ih / 2);
    ctx.fill();
    ctx.restore();
  }
}

export async function composeScreenshot(
  rawPath: string,
  size: { w: number; h: number },
  theme: Theme,
  text: ComposeText,
): Promise<Buffer> {
  const img = await loadImage(rawPath);
  const headFamily = theme.fontFamily ?? HEAD_FAMILY;
  const bodyFamily = theme.fontFamily ?? BODY_FAMILY;
  const frameStyle = theme.frameStyle ?? "bezel";
  const L = computeLayout(size, img.width / img.height, {
    deviceWidthRatio: theme.deviceWidthRatio,
    copyHeightRatio: theme.copyHeightRatio,
  });

  const canvas = createCanvas(size.w, size.h);
  const ctx = canvas.getContext("2d");
  applyBackground(ctx, theme.background, size.w, size.h);

  if (frameStyle === "bezel") {
    drawBezel(ctx, L.screen, L.corner, size.w);
  } else {
    // screen-only: a plain drop shadow behind the rounded screenshot.
    ctx.save();
    ctx.shadowColor = "rgba(0,0,0,0.22)";
    ctx.shadowBlur = Math.round(size.w * 0.02);
    ctx.shadowOffsetY = Math.round(size.h * 0.006);
    roundedPath(ctx, L.screen.x, L.screen.y, L.screen.w, L.screen.h, L.corner);
    ctx.fillStyle = "#000";
    ctx.fill();
    ctx.restore();
  }

  // The screenshot, clipped to rounded corners.
  ctx.save();
  roundedPath(ctx, L.screen.x, L.screen.y, L.screen.w, L.screen.h, L.corner);
  ctx.clip();
  ctx.drawImage(img, L.screen.x, L.screen.y, L.screen.w, L.screen.h);
  ctx.restore();

  // Wrap text to multiple lines rather than letting fillText's maxWidth
  // horizontally squish a long headline onto one line.
  ctx.textAlign = "left";
  const measure = (t: string) => ctx.measureText(t).width;
  let cursorY = L.headline.y;
  if (text.headline) {
    ctx.fillStyle = theme.headlineColor;
    ctx.font = `600 ${L.headline.fontSize}px ${headFamily}`;
    const lines = wrapLines(text.headline, L.headline.maxWidth, measure);
    const lh = Math.round(L.headline.fontSize * 1.22);
    lines.forEach((ln, i) => ctx.fillText(ln, L.headline.x, cursorY + i * lh));
    cursorY += lines.length * lh + Math.round(L.headline.fontSize * 0.35);
  }
  if (text.subhead) {
    ctx.fillStyle = theme.subheadColor;
    ctx.font = `400 ${L.subhead.fontSize}px ${bodyFamily}`;
    const subY = Math.max(cursorY, L.subhead.y);
    const lines = wrapLines(text.subhead, L.subhead.maxWidth, measure);
    const lh = Math.round(L.subhead.fontSize * 1.3);
    lines.forEach((ln, i) => ctx.fillText(ln, L.subhead.x, subY + i * lh));
  }

  const { data } = ctx.getImageData(0, 0, size.w, size.h);
  // getImageData returns a Uint8ClampedArray; view the same bytes as Uint8Array.
  return pngEncodeRgb(size.w, size.h, new Uint8Array(data.buffer, data.byteOffset, data.byteLength));
}
