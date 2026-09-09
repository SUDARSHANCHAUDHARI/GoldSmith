export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface FrameLayout {
  canvas: { w: number; h: number };
  screen: Rect;
  corner: number;
  headline: { x: number; y: number; maxWidth: number; fontSize: number };
  subhead: { x: number; y: number; maxWidth: number; fontSize: number };
}

export function computeLayout(
  size: { w: number; h: number },
  srcAspect: number, // width / height of the raw screenshot
  opts: { deviceWidthRatio: number; copyHeightRatio: number },
): FrameLayout {
  const copyH = size.h * opts.copyHeightRatio;
  const areaY = copyH;
  const areaH = size.h - copyH;

  let w = size.w * opts.deviceWidthRatio;
  let h = w / srcAspect;
  const maxH = areaH * 0.94;
  if (h > maxH) {
    h = maxH;
    w = h * srcAspect;
  }
  const x = (size.w - w) / 2;
  const y = areaY + (areaH - h) / 2;

  const pad = size.w * 0.08;
  const headFont = Math.round(size.w * 0.052);
  const subFont = Math.round(size.w * 0.032);

  return {
    canvas: { w: size.w, h: size.h },
    screen: { x, y, w, h },
    corner: Math.round(size.w * 0.03),
    headline: {
      x: pad,
      y: Math.round(copyH * 0.42),
      maxWidth: size.w - pad * 2,
      fontSize: headFont,
    },
    subhead: {
      x: pad,
      y: Math.round(copyH * 0.72),
      maxWidth: size.w - pad * 2,
      fontSize: subFont,
    },
  };
}
