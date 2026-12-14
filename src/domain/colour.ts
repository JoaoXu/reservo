// Colour science for the design families: sRGB hex <-> OKLCH (Björn
// Ottosson's OKLab), used to derive an accessible accent from an owner's
// brand colour. Moving lightness in OKLCH keeps the hue the owner chose,
// which mixing with black or white in sRGB does not.
import { contrast } from './design.ts';

export interface Oklch { l: number; c: number; h: number }

const lin = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const gam = (c: number) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);

export function hexToOklch(hex: string): Oklch {
  const n = Number.parseInt(hex.slice(1), 16);
  const r = lin(((n >> 16) & 255) / 255), g = lin(((n >> 8) & 255) / 255), b = lin((n & 255) / 255);
  const l_ = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m_ = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s_ = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const L = 0.2104542553 * l_ + 0.793617785 * m_ - 0.0040720468 * s_;
  const A = 1.9779984951 * l_ - 2.428592205 * m_ + 0.4505937099 * s_;
  const B = 0.0259040371 * l_ + 0.7827717662 * m_ - 0.808675766 * s_;
  return { l: L, c: Math.hypot(A, B), h: (Math.atan2(B, A) * 180) / Math.PI };
}

function toRgb({ l, c, h }: Oklch): [number, number, number] {
  const a = c * Math.cos((h * Math.PI) / 180), b = c * Math.sin((h * Math.PI) / 180);
  const l_ = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m_ = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s_ = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l_ - 3.3077115913 * m_ + 0.2309699292 * s_,
    -1.2684380046 * l_ + 2.6097574011 * m_ - 0.3413193965 * s_,
    -0.0041960863 * l_ - 0.7034186147 * m_ + 1.707614701 * s_,
  ];
}

/** OKLCH to a hex colour; a colour outside sRGB loses chroma until it fits (hue and lightness kept). */
export function oklchToHex(v: Oklch): string {
  let c = v.c;
  let rgb = toRgb({ ...v, c });
  for (let i = 0; i < 40 && rgb.some((x) => x < -0.0005 || x > 1.0005); i++) {
    c *= 0.92;
    rgb = toRgb({ ...v, c });
  }
  const to = (x: number) => Math.round(Math.min(1, Math.max(0, gam(Math.min(1, Math.max(0, x))))) * 255).toString(16).padStart(2, '0');
  return `#${to(rgb[0])}${to(rgb[1])}${to(rgb[2])}`;
}

const NEAR_BLACK = '#0b0b0c';

/**
 * An accent that works on `bg`, from the owner's brand colour: at least 3:1
 * against the background (WCAG for interface components) and a text colour
 * (white or near-black) that reads at 4.5:1 on it. The hue is kept; lightness
 * moves away from the background until both hold. `adjusted` says whether the
 * colour had to change, so the owner can be told.
 */
export function accessibleAccent(brand: string, bg: string): { accent: string; onAccent: string; adjusted: boolean } {
  const base = hexToOklch(brand);
  const darkBg = contrast(bg, '#ffffff') > contrast(bg, NEAR_BLACK);
  let best = brand.toLowerCase();
  for (let i = 0; i <= 45; i++) {
    const l = Math.min(0.97, Math.max(0.12, base.l + (darkBg ? 1 : -1) * i * 0.02));
    const accent = i === 0 ? brand.toLowerCase() : oklchToHex({ ...base, l });
    const onWhite = contrast(accent, '#ffffff'), onBlack = contrast(accent, NEAR_BLACK);
    best = accent;
    if (contrast(accent, bg) >= 3 && Math.max(onWhite, onBlack) >= 4.5) {
      return { accent, onAccent: onWhite >= onBlack ? '#ffffff' : NEAR_BLACK, adjusted: i > 0 };
    }
  }
  return { accent: best, onAccent: contrast(best, '#ffffff') >= contrast(best, NEAR_BLACK) ? '#ffffff' : NEAR_BLACK, adjusted: true };
}
