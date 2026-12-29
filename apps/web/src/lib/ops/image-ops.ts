/**
 * Pure RGBA ImageData pixel processing lab (zero canvas.toBlob compression!).
 * Output PNGs are encoded via real WASM OxiPNG or lossless uncompressed PNG when requested.
 */

export type ImageFilterPreset =
  | 'none' | 'grayscale' | 'sepia' | 'invert' | 'blur' | 'sharpen' | 'emboss'
  | 'edge' | 'pixelate' | 'posterize' | 'threshold' | 'duotone' | 'colorize'
  | 'gamma' | 'hue-shift' | 'halftone' | 'grain' | 'solarize' | 'vignette'
  | 'sketch' | 'green-screen' | 'white-bg' | 'protanopia' | 'deuteranopia' | 'tritanopia';

function clampByte(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}

function convolve3x3(src: ImageData, kernel: readonly number[], bias = 0, div = 1): ImageData {
  const { width: w, height: h, data } = src;
  const out = new ImageData(w, h);
  const dst = out.data;
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      let r = 0; let g = 0; let b = 0;
      for (let ky = -1; ky <= 1; ky += 1) {
        const sy = Math.max(0, Math.min(h - 1, y + ky));
        for (let kx = -1; kx <= 1; kx += 1) {
          const sx = Math.max(0, Math.min(w - 1, x + kx));
          const idx = (sy * w + sx) * 4;
          const weight = kernel[(ky + 1) * 3 + (kx + 1)]!;
          r += data[idx]! * weight;
          g += data[idx + 1]! * weight;
          b += data[idx + 2]! * weight;
        }
      }
      const o = (y * w + x) * 4;
      dst[o] = clampByte(r / div + bias);
      dst[o + 1] = clampByte(g / div + bias);
      dst[o + 2] = clampByte(b / div + bias);
      dst[o + 3] = data[o + 3]!;
    }
  }
  return out;
}

export function applyImageFilter(src: ImageData, preset: ImageFilterPreset, intensity = 50): ImageData {
  if (preset === 'none') return new ImageData(new Uint8ClampedArray(src.data), src.width, src.height);
  if (preset === 'blur') return convolve3x3(src, [1, 2, 1, 2, 4, 2, 1, 2, 1], 0, 16);
  if (preset === 'sharpen') return convolve3x3(src, [0, -1, 0, -1, 5, -1, 0, -1, 0]);
  if (preset === 'emboss') return convolve3x3(src, [-2, -1, 0, -1, 1, 1, 0, 1, 2], 128, 1);

  const { width: w, height: h, data } = src;
  const out = new ImageData(w, h);
  const dst = out.data;

  if (preset === 'edge' || preset === 'sketch') {
    for (let y = 0; y < h; y += 1) {
      for (let x = 0; x < w; x += 1) {
        const lum = (xx: number, yy: number): number => {
          const sx = Math.max(0, Math.min(w - 1, xx));
          const sy = Math.max(0, Math.min(h - 1, yy));
          const i = (sy * w + sx) * 4;
          return 0.299 * data[i]! + 0.587 * data[i + 1]! + 0.114 * data[i + 2]!;
        };
        const gx = -lum(x - 1, y - 1) - 2 * lum(x - 1, y) - lum(x - 1, y + 1) + lum(x + 1, y - 1) + 2 * lum(x + 1, y) + lum(x + 1, y + 1);
        const gy = -lum(x - 1, y - 1) - 2 * lum(x, y - 1) - lum(x + 1, y - 1) + lum(x - 1, y + 1) + 2 * lum(x, y + 1) + lum(x + 1, y + 1);
        const mag = Math.min(255, Math.sqrt(gx * gx + gy * gy));
        const val = preset === 'sketch' ? 255 - mag : mag;
        const o = (y * w + x) * 4;
        dst[o] = val; dst[o + 1] = val; dst[o + 2] = val; dst[o + 3] = data[o + 3]!;
      }
    }
    return out;
  }

  if (preset === 'pixelate') {
    const block = Math.max(2, Math.round((intensity / 100) * 24) + 2);
    for (let y = 0; y < h; y += block) {
      for (let x = 0; x < w; x += block) {
        const sx = Math.min(w - 1, x + Math.floor(block / 2));
        const sy = Math.min(h - 1, y + Math.floor(block / 2));
        const si = (sy * w + sx) * 4;
        for (let dy = 0; dy < block && y + dy < h; dy += 1) {
          for (let dx = 0; dx < block && x + dx < w; dx += 1) {
            const di = ((y + dy) * w + (x + dx)) * 4;
            dst[di] = data[si]!; dst[di + 1] = data[si + 1]!; dst[di + 2] = data[si + 2]!; dst[di + 3] = data[si + 3]!;
          }
        }
      }
    }
    return out;
  }

  const levels = Math.max(2, Math.round((intensity / 100) * 12) + 2);
  const thresh = Math.round((intensity / 100) * 255);
  const gammaVal = 0.3 + (intensity / 100) * 2.7;
  const cx = w / 2; const cy = h / 2; const maxDist = Math.sqrt(cx * cx + cy * cy);

  for (let i = 0; i < data.length; i += 4) {
    let r = data[i]!; let g = data[i + 1]!; let b = data[i + 2]!; let a = data[i + 3]!;
    const lum = 0.299 * r + 0.587 * g + 0.114 * b;
    switch (preset) {
      case 'grayscale': r = lum; g = lum; b = lum; break;
      case 'sepia': {
        const nr = 0.393 * r + 0.769 * g + 0.189 * b;
        const ng = 0.349 * r + 0.686 * g + 0.168 * b;
        const nb = 0.272 * r + 0.534 * g + 0.131 * b;
        r = nr; g = ng; b = nb; break;
      }
      case 'invert': r = 255 - r; g = 255 - g; b = 255 - b; break;
      case 'posterize': {
        const step = 255 / (levels - 1);
        r = Math.round(r / step) * step; g = Math.round(g / step) * step; b = Math.round(b / step) * step; break;
      }
      case 'threshold': {
        const v = lum >= thresh ? 255 : 0; r = v; g = v; b = v; break;
      }
      case 'duotone': {
        const t = lum / 255;
        r = 15 * (1 - t) + 56 * t;
        g = 23 * (1 - t) + 189 * t;
        b = 66 * (1 - t) + 248 * t;
        break;
      }
      case 'colorize': {
        const t = lum / 255;
        r = t * 99 + (1 - t) * 14;
        g = t * 182 + (1 - t) * 32;
        b = t * 255 + (1 - t) * 72;
        break;
      }
      case 'gamma':
        r = 255 * Math.pow(r / 255, 1 / gammaVal);
        g = 255 * Math.pow(g / 255, 1 / gammaVal);
        b = 255 * Math.pow(b / 255, 1 / gammaVal);
        break;
      case 'hue-shift': {
        const nr = g; const ng = b; const nb = r;
        const mix = intensity / 100;
        r = r * (1 - mix) + nr * mix; g = g * (1 - mix) + ng * mix; b = b * (1 - mix) + nb * mix;
        break;
      }
      case 'halftone': {
        const px = (i / 4) % w; const py = Math.floor(i / 4 / w);
        const dot = Math.sin(px * 0.65) * Math.sin(py * 0.65) * 90;
        const v = lum + dot > 128 ? 255 : 15; r = v; g = v; b = v; break;
      }
      case 'grain': {
        const n = (((i * 2654435761) >>> 24) - 128) * (intensity / 140);
        r += n; g += n; b += n; break;
      }
      case 'solarize':
        r = r > thresh ? 255 - r : r; g = g > thresh ? 255 - g : g; b = b > thresh ? 255 - b : b; break;
      case 'vignette': {
        const px = (i / 4) % w; const py = Math.floor(i / 4 / w);
        const d = Math.sqrt((px - cx) ** 2 + (py - cy) ** 2) / Math.max(1, maxDist);
        const factor = Math.max(0.15, 1 - d * d * (intensity / 65));
        r *= factor; g *= factor; b *= factor; break;
      }
      case 'green-screen':
        if (g > r * 1.25 && g > b * 1.25 && g > 70) a = 0;
        break;
      case 'white-bg':
        if (r > 220 && g > 220 && b > 220) a = 0;
        break;
      case 'protanopia': {
        const nr = 0.567 * r + 0.433 * g; const ng = 0.558 * r + 0.442 * g; const nb = 0.242 * g + 0.758 * b;
        r = nr; g = ng; b = nb; break;
      }
      case 'deuteranopia': {
        const nr = 0.625 * r + 0.375 * g; const ng = 0.7 * r + 0.3 * g; const nb = 0.3 * g + 0.7 * b;
        r = nr; g = ng; b = nb; break;
      }
      case 'tritanopia': {
        const nr = 0.95 * r + 0.05 * g; const ng = 0.433 * g + 0.567 * b; const nb = 0.475 * g + 0.525 * b;
        r = nr; g = ng; b = nb; break;
      }
      default: break;
    }
    dst[i] = clampByte(r); dst[i + 1] = clampByte(g); dst[i + 2] = clampByte(b); dst[i + 3] = clampByte(a);
  }
  return out;
}

export function extractDominantColors(src: ImageData, count = 6): string[] {
  const buckets = new Map<string, number>();
  const step = Math.max(4, Math.floor(src.data.length / 4 / 2000) * 4);
  for (let i = 0; i < src.data.length; i += step) {
    if (src.data[i + 3]! < 128) continue;
    const r = (src.data[i]! >> 4) << 4;
    const g = (src.data[i + 1]! >> 4) << 4;
    const b = (src.data[i + 2]! >> 4) << 4;
    const hex = `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b.toString(16).padStart(2, '0')}`;
    buckets.set(hex, (buckets.get(hex) ?? 0) + 1);
  }
  return Array.from(buckets.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, count)
    .map(([hex]) => hex);
}

export function imageToAscii(src: ImageData, cols = 68): string {
  const chars = ' .:-=+*#%@';
  const stepX = Math.max(1, src.width / cols);
  const stepY = stepX * 2;
  const rows: string[] = [];
  for (let y = 0; y < src.height; y += stepY) {
    let line = '';
    for (let x = 0; x < src.width; x += stepX) {
      const i = (Math.floor(y) * src.width + Math.floor(x)) * 4;
      const lum = (0.299 * src.data[i]! + 0.587 * src.data[i + 1]! + 0.114 * src.data[i + 2]!) / 255;
      line += chars[Math.min(chars.length - 1, Math.floor(lum * chars.length))]!;
    }
    rows.push(line);
  }
  return rows.join('\n');
}
