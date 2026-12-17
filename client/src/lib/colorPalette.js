/**
 * Fast, 100% offline album-art dominant color palette extractor using HTML5 Canvas.
 * Extracts a harmonious Persona-style 3-color palette:
 *  - accent: vivid bright primary color for highlights, Tarot rim, visualizer & Play orb
 *  - secondary: complementary/secondary bright tone for gradients & holographic sheen
 *  - deep: rich dark atmospheric tone for the fullscreen background tint & bottom vignette
 */

export const DEFAULT_P3_PALETTE = {
  accent: '#00e5ff',
  accentRgb: '0, 229, 255',
  secondary: '#627bff',
  secondaryRgb: '98, 123, 255',
  deep: '#05153f',
  deepRgb: '5, 21, 63',
  tint: '#0038b8',
  tintRgb: '0, 56, 184',
};

const paletteCache = new Map();

function rgbToHsl(r, g, b) {
  r /= 255;
  g /= 255;
  b /= 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  let h = 0;
  let s = 0;
  const l = (max + min) / 2;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case r:
        h = (g - b) / d + (g < b ? 6 : 0);
        break;
      case g:
        h = (b - r) / d + 2;
        break;
      case b:
        h = (r - g) / d + 4;
        break;
    }
    h /= 6;
  }
  return [h * 360, s, l];
}

function hslToRgb(h, s, l) {
  h = ((h % 360) + 360) % 360 / 360;
  if (s === 0) {
    const v = Math.round(l * 255);
    return [v, v, v];
  }
  const hue2rgb = (p, q, t) => {
    if (t < 0) t += 1;
    if (t > 1) t -= 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  return [
    Math.round(hue2rgb(p, q, h + 1 / 3) * 255),
    Math.round(hue2rgb(p, q, h) * 255),
    Math.round(hue2rgb(p, q, h - 1 / 3) * 255),
  ];
}

function rgbToHex(r, g, b) {
  return (
    '#' +
    [r, g, b]
      .map((x) => Math.max(0, Math.min(255, Math.round(x))).toString(16).padStart(2, '0'))
      .join('')
  );
}

function hueDistance(h1, h2) {
  const diff = Math.abs(h1 - h2) % 360;
  return diff > 180 ? 360 - diff : diff;
}

export async function extractCoverPalette(imgSrc) {
  if (!imgSrc) return DEFAULT_P3_PALETTE;
  if (paletteCache.has(imgSrc)) return paletteCache.get(imgSrc);

  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const size = 44;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        ctx.drawImage(img, 0, 0, size, size);
        const { data } = ctx.getImageData(0, 0, size, size);

        // Quantize into 24 hue buckets (15 deg each) + track vibrant & dark pixels
        const buckets = Array.from({ length: 24 }, () => ({
          count: 0,
          score: 0,
          rSum: 0,
          gSum: 0,
          bSum: 0,
          satSum: 0,
          lumSum: 0,
        }));

        let totalR = 0;
        let totalG = 0;
        let totalB = 0;
        let totalCount = 0;

        for (let i = 0; i < data.length; i += 4) {
          const a = data[i + 3];
          if (a < 180) continue;
          const r = data[i];
          const g = data[i + 1];
          const b = data[i + 2];
          const [h, s, l] = rgbToHsl(r, g, b);

          totalR += r;
          totalG += g;
          totalB += b;
          totalCount++;

          // Skip near-black, near-white, or dead-gray pixels for accent buckets
          if (l < 0.08 || l > 0.93) continue;
          const idx = Math.floor(h / 15) % 24;
          // Reward vivid, mid-luminance colors heavily
          const lumBell = 1 - Math.abs(l - 0.52) * 1.6;
          const weight = (0.18 + s * s * 2.8) * Math.max(0.15, lumBell);

          const bkt = buckets[idx];
          bkt.count += 1;
          bkt.score += weight;
          bkt.rSum += r * weight;
          bkt.gSum += g * weight;
          bkt.bSum += b * weight;
          bkt.satSum += s * weight;
          bkt.lumSum += l * weight;
        }

        const ranked = buckets
          .map((b, idx) => ({ ...b, idx, hue: idx * 15 + 7.5 }))
          .filter((b) => b.score > 0.5)
          .sort((a, b) => b.score - a.score);

        if (ranked.length === 0) {
          // Monochrome artwork fallback -> sleek silver-cyan Persona tone derived from average brightness
          const avg = totalCount ? (totalR + totalG + totalB) / (3 * totalCount) : 120;
          const lum = avg > 140 ? 0.68 : 0.56;
          const [ar, ag, ab] = hslToRgb(205, 0.72, lum);
          const result = {
            accent: rgbToHex(ar, ag, ab),
            accentRgb: `${ar}, ${ag}, ${ab}`,
            secondary: '#7aa2ff',
            secondaryRgb: '122, 162, 255',
            deep: '#071026',
            deepRgb: '7, 16, 38',
            tint: '#18346e',
            tintRgb: '24, 52, 110',
          };
          paletteCache.set(imgSrc, result);
          resolve(result);
          return;
        }

        // Primary vibrant accent
        const top = ranked[0];
        const topR = top.rSum / top.score;
        const topG = top.gSum / top.score;
        const topB = top.bSum / top.score;
        const [h1, s1, l1] = rgbToHsl(topR, topG, topB);

        // Ensure accent pops cleanly on dark glass (minimum saturation & bright luminance)
        const accSat = Math.max(0.68, Math.min(0.96, s1 * 1.25));
        const accLum = Math.max(0.54, Math.min(0.72, l1 < 0.42 ? 0.6 : l1));
        const [ar, ag, ab] = hslToRgb(h1, accSat, accLum);

        // Secondary distinct color (at least 38 deg away in hue, or shifted analogous +38 deg)
        const secondBucket = ranked.find((b) => hueDistance(b.hue, h1) >= 38);
        let h2 = (h1 + 42) % 360;
        let s2 = Math.max(0.62, accSat * 0.9);
        if (secondBucket) {
          const [sh, ss] = rgbToHsl(
            secondBucket.rSum / secondBucket.score,
            secondBucket.gSum / secondBucket.score,
            secondBucket.bSum / secondBucket.score
          );
          h2 = sh;
          s2 = Math.max(0.6, Math.min(0.95, ss * 1.2));
        }
        const [sr, sg, sb] = hslToRgb(h2, s2, 0.6);

        // Deep rich atmosphere color & mid tint color matching the cover's dominant hue
        const [dr, dg, db] = hslToRgb(h1, Math.max(0.45, Math.min(0.85, s1 * 1.1)), 0.11);
        const [tr, tg, tb] = hslToRgb(h1, Math.max(0.55, Math.min(0.9, s1 * 1.15)), 0.32);

        const palette = {
          accent: rgbToHex(ar, ag, ab),
          accentRgb: `${ar}, ${ag}, ${ab}`,
          secondary: rgbToHex(sr, sg, sb),
          secondaryRgb: `${sr}, ${sg}, ${sb}`,
          deep: rgbToHex(dr, dg, db),
          deepRgb: `${dr}, ${dg}, ${db}`,
          tint: rgbToHex(tr, tg, tb),
          tintRgb: `${tr}, ${tg}, ${tb}`,
        };

        paletteCache.set(imgSrc, palette);
        resolve(palette);
      } catch {
        resolve(DEFAULT_P3_PALETTE);
      }
    };
    img.onerror = () => resolve(DEFAULT_P3_PALETTE);
    img.src = imgSrc;
  });
}
