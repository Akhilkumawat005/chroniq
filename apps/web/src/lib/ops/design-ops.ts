export interface RgbColor { readonly r: number; readonly g: number; readonly b: number; }
export interface HslColor { readonly h: number; readonly s: number; readonly l: number; }

export function hexToRgb(hex: string): RgbColor {
  const clean = hex.replace('#', '').trim();
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean.padEnd(6, '0').slice(0, 6);
  return {
    r: parseInt(full.slice(0, 2), 16) || 0,
    g: parseInt(full.slice(2, 4), 16) || 0,
    b: parseInt(full.slice(4, 6), 16) || 0
  };
}

export function rgbToHex({ r, g, b }: RgbColor): string {
  const c = (n: number): string => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
  return `#${c(r)}${c(g)}${c(b)}`;
}

export function rgbToHsl({ r, g, b }: RgbColor): HslColor {
  const rn = r / 255; const gn = g / 255; const bn = b / 255;
  const max = Math.max(rn, gn, bn); const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  let h = 0; let s = 0;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case rn: h = (gn - bn) / d + (gn < bn ? 6 : 0); break;
      case gn: h = (bn - rn) / d + 2; break;
      default: h = (rn - gn) / d + 4; break;
    }
    h *= 60;
  }
  return { h: Math.round(h), s: Math.round(s * 100), l: Math.round(l * 100) };
}

export function hslToRgb({ h, s, l }: HslColor): RgbColor {
  const sn = s / 100; const ln = l / 100;
  const c = (1 - Math.abs(2 * ln - 1)) * sn;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = ln - c / 2;
  let rn = 0; let gn = 0; let bn = 0;
  const hn = ((h % 360) + 360) % 360;
  if (hn < 60) { rn = c; gn = x; }
  else if (hn < 120) { rn = x; gn = c; }
  else if (hn < 180) { gn = c; bn = x; }
  else if (hn < 240) { gn = x; bn = c; }
  else if (hn < 300) { rn = x; bn = c; }
  else { rn = c; bn = x; }
  return { r: Math.round((rn + m) * 255), g: Math.round((gn + m) * 255), b: Math.round((bn + m) * 255) };
}

export function rgbToCmyk({ r, g, b }: RgbColor): { c: number; m: number; y: number; k: number } {
  const rn = r / 255; const gn = g / 255; const bn = b / 255;
  const k = 1 - Math.max(rn, gn, bn);
  if (k === 1) return { c: 0, m: 0, y: 0, k: 100 };
  return {
    c: Math.round(((1 - rn - k) / (1 - k)) * 100),
    m: Math.round(((1 - gn - k) / (1 - k)) * 100),
    y: Math.round(((1 - bn - k) / (1 - k)) * 100),
    k: Math.round(k * 100)
  };
}

export function relativeLuminance(rgb: RgbColor): number {
  const ch = [rgb.r, rgb.g, rgb.b].map((v) => {
    const n = v / 255;
    return n <= 0.03928 ? n / 12.92 : Math.pow((n + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * ch[0]! + 0.7152 * ch[1]! + 0.0722 * ch[2]!;
}

export function contrastRatio(hexA: string, hexB: string): number {
  const l1 = relativeLuminance(hexToRgb(hexA));
  const l2 = relativeLuminance(hexToRgb(hexB));
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

export function buildPalette(hex: string, mode: 'analogous' | 'complementary' | 'triadic' | 'shades'): string[] {
  const hsl = rgbToHsl(hexToRgb(hex));
  if (mode === 'complementary') {
    return [
      rgbToHex(hslToRgb({ h: hsl.h, s: hsl.s, l: Math.max(15, hsl.l - 18) })),
      hex,
      rgbToHex(hslToRgb({ h: hsl.h, s: hsl.s, l: Math.min(88, hsl.l + 18) })),
      rgbToHex(hslToRgb({ h: (hsl.h + 180) % 360, s: hsl.s, l: hsl.l })),
      rgbToHex(hslToRgb({ h: (hsl.h + 180) % 360, s: hsl.s, l: Math.min(88, hsl.l + 18) }))
    ];
  }
  if (mode === 'triadic') {
    return [0, 120, 240].flatMap((off) => [
      rgbToHex(hslToRgb({ h: (hsl.h + off) % 360, s: hsl.s, l: hsl.l })),
      rgbToHex(hslToRgb({ h: (hsl.h + off) % 360, s: Math.max(20, hsl.s - 15), l: Math.min(85, hsl.l + 18) }))
    ]).slice(0, 5);
  }
  if (mode === 'shades') {
    return [18, 34, 50, 68, 84].map((l) => rgbToHex(hslToRgb({ h: hsl.h, s: hsl.s, l })));
  }
  return [-40, -20, 0, 20, 40].map((off) => rgbToHex(hslToRgb({ h: (hsl.h + off + 360) % 360, s: hsl.s, l: hsl.l })));
}

export function simulateColorBlindness(rgb: RgbColor, kind: 'protanopia' | 'deuteranopia' | 'tritanopia'): RgbColor {
  const m =
    kind === 'protanopia'
      ? [0.567, 0.433, 0, 0.558, 0.442, 0, 0, 0.242, 0.758]
      : kind === 'deuteranopia'
        ? [0.625, 0.375, 0, 0.7, 0.3, 0, 0, 0.3, 0.7]
        : [0.95, 0.05, 0, 0, 0.433, 0.567, 0, 0.475, 0.525];
  return {
    r: Math.round(rgb.r * m[0]! + rgb.g * m[1]! + rgb.b * m[2]!),
    g: Math.round(rgb.r * m[3]! + rgb.g * m[4]! + rgb.b * m[5]!),
    b: Math.round(rgb.r * m[6]! + rgb.g * m[7]! + rgb.b * m[8]!)
  };
}

export function buildClampCss(minPx: number, maxPx: number, minVw = 375, maxVw = 1280): string {
  const slope = (maxPx - minPx) / (maxVw - minVw);
  const intercept = minPx - slope * minVw;
  const interceptRem = (intercept / 16).toFixed(4);
  const slopeVw = (slope * 100).toFixed(4);
  return `clamp(${(minPx / 16).toFixed(3)}rem, ${interceptRem}rem + ${slopeVw}vw, ${(maxPx / 16).toFixed(3)}rem)`;
}
