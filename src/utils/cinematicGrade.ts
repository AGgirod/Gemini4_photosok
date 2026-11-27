export type CinemaPresetId = 'teal-amber' | 'deep-drama' | 'warm-gold';

export interface GradeSettings {
  preset: CinemaPresetId;
  contrast: number; // 85..135 (default 110)
  saturation: number; // 80..140 (default 112)
  tealShadows: number; // 0..100 (default 58)
  amberHighlights: number; // 0..100 (default 62)
  halation: number; // 0..100 (default 35)
  centerFocusLight: number; // 0..100 (default 42)
  vignette: number; // 0..100 (default 48)
  focusX: number; // 0..1 (default 0.5)
  focusY: number; // 0..1 (default 0.58)
}

export const PRESET_CONFIGS: Record<
  CinemaPresetId,
  { label: string; settings: Omit<GradeSettings, 'focusX' | 'focusY'> }
> = {
  'teal-amber': {
    label: 'طلایی و زمردی شب',
    settings: {
      preset: 'teal-amber',
      contrast: 112,
      saturation: 110,
      tealShadows: 62,
      amberHighlights: 64,
      halation: 36,
      centerFocusLight: 45,
      vignette: 46,
    },
  },
  'deep-drama': {
    label: 'درام عمیق ۳۵ میلی‌متری',
    settings: {
      preset: 'deep-drama',
      contrast: 122,
      saturation: 104,
      tealShadows: 74,
      amberHighlights: 52,
      halation: 28,
      centerFocusLight: 58,
      vignette: 64,
    },
  },
  'warm-gold': {
    label: 'نور گرم طلایی',
    settings: {
      preset: 'warm-gold',
      contrast: 108,
      saturation: 118,
      tealShadows: 32,
      amberHighlights: 78,
      halation: 46,
      centerFocusLight: 40,
      vignette: 34,
    },
  },
};

export const INITIAL_GRADE_SETTINGS: GradeSettings = {
  ...PRESET_CONFIGS['teal-amber'].settings,
  focusX: 0.5,
  focusY: 0.58,
};

function clampByte(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : v;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Applies pure color-grading, tonal S-curve, teal/amber split toning,
 * warm highlight halation, central-subject key lighting, and edge vignette
 * directly on canvas without altering any spatial geometry or image details.
 */
export function renderCinematicToCanvas(
  sourceImage: HTMLImageElement,
  targetCanvas: HTMLCanvasElement,
  settings: GradeSettings,
  maxDimension?: number
): void {
  const srcW = sourceImage.naturalWidth || sourceImage.width;
  const srcH = sourceImage.naturalHeight || sourceImage.height;
  if (!srcW || !srcH) return;

  let outW = srcW;
  let outH = srcH;
  if (maxDimension && Math.max(srcW, srcH) > maxDimension) {
    const scale = maxDimension / Math.max(srcW, srcH);
    outW = Math.round(srcW * scale);
    outH = Math.round(srcH * scale);
  }

  targetCanvas.width = outW;
  targetCanvas.height = outH;

  const ctx = targetCanvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return;

  // Step 1: Draw original image cleanly
  ctx.clearRect(0, 0, outW, outH);
  ctx.drawImage(sourceImage, 0, 0, outW, outH);

  // Step 2: Pixel-level Filmic S-Curve + Split Toning (Teal Shadows / Amber Highlights) + Saturation
  const imageData = ctx.getImageData(0, 0, outW, outH);
  const data = imageData.data;

  const contrastFactor = (settings.contrast - 100) / 100; // -0.15 .. +0.35
  const satFactor = settings.saturation / 100;
  const tealStrength = (settings.tealShadows / 100) * 28;
  const amberStrength = (settings.amberHighlights / 100) * 32;

  // Precompute 256-entry filmic S-curve lookup table for speed
  const lut = new Uint8Array(256);
  const sCurveAmount = 0.22 + contrastFactor * 0.55;
  for (let i = 0; i < 256; i++) {
    const x = i / 255;
    // Gentle lifted blacks (cinematic matte floor ~0.015) + smooth shoulder roll-off
    const lifted = x * 0.985 + 0.012;
    const s = lifted - Math.sin(lifted * Math.PI * 2) * (sCurveAmount * 0.14);
    const contrasted = (s - 0.5) * (1 + contrastFactor * 0.6) + 0.5;
    lut[i] = clampByte(Math.round(contrasted * 255));
  }

  for (let i = 0; i < data.length; i += 4) {
    // Apply S-curve LUT
    let r = lut[data[i]];
    let g = lut[data[i + 1]];
    let b = lut[data[i + 2]];

    // Luminance (0..1)
    const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;

    // Vibrance / Saturation preserving skin tones gently
    const maxC = Math.max(r, g, b);
    const minC = Math.min(r, g, b);
    const existingSat = maxC > 0 ? (maxC - minC) / maxC : 0;
    const adaptiveSat = 1 + (satFactor - 1) * (1 - existingSat * 0.35);

    const gray = 0.299 * r + 0.587 * g + 0.114 * b;
    r = gray + (r - gray) * adaptiveSat;
    g = gray + (g - gray) * adaptiveSat;
    b = gray + (b - gray) * adaptiveSat;

    // Shadow weight (strongest in deep-to-mid shadows, smooth falloff before skin midtones)
    const shadowW = (1 - smoothstep(0.06, 0.5, lum)) * smoothstep(0.0, 0.08, lum + 0.04);
    // Highlight weight (warm amber-gold on bright tones & architectural lights)
    const highlightW = smoothstep(0.4, 0.92, lum);

    // Teal-Emerald shadow split tone
    r -= shadowW * tealStrength * 0.85;
    g += shadowW * tealStrength * 0.28;
    b += shadowW * tealStrength * 0.55;

    // Warm Golden-Amber highlight split tone
    r += highlightW * amberStrength * 0.95;
    g += highlightW * amberStrength * 0.36;
    b -= highlightW * amberStrength * 0.65;

    data[i] = clampByte(r);
    data[i + 1] = clampByte(g);
    data[i + 2] = clampByte(b);
  }

  ctx.putImageData(imageData, 0, 0);

  // Step 3: Subtle Cinematic Highlight Halation (warm bloom on bright lights)
  if (settings.halation > 0) {
    const glowCanvas = document.createElement('canvas');
    const glowScale = 0.25;
    glowCanvas.width = Math.max(1, Math.round(outW * glowScale));
    glowCanvas.height = Math.max(1, Math.round(outH * glowScale));
    const gCtx = glowCanvas.getContext('2d');
    if (gCtx) {
      gCtx.filter = `blur(${Math.max(4, Math.round(Math.min(outW, outH) * 0.015))}px) brightness(1.05) contrast(1.65)`;
      gCtx.drawImage(targetCanvas, 0, 0, glowCanvas.width, glowCanvas.height);

      // Tint halation warm golden-amber
      gCtx.globalCompositeOperation = 'source-atop';
      gCtx.fillStyle = 'rgba(255, 190, 105, 0.38)';
      gCtx.fillRect(0, 0, glowCanvas.width, glowCanvas.height);

      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      ctx.globalAlpha = (settings.halation / 100) * 0.32;
      ctx.drawImage(glowCanvas, 0, 0, outW, outH);
      ctx.restore();
    }
  }

  // Step 4: Sculptural Central-Subject Key Light (guides eye smoothly onto central subjects)
  const fx = outW * settings.focusX;
  const fy = outH * settings.focusY;
  const diag = Math.hypot(outW, outH);

  if (settings.centerFocusLight > 0) {
    const keyRadius = diag * 0.42;
    const keyGrad = ctx.createRadialGradient(fx, fy, 0, fx, fy, keyRadius);
    const alpha = (settings.centerFocusLight / 100) * 0.42;
    keyGrad.addColorStop(0, `rgba(255, 228, 178, ${alpha})`);
    keyGrad.addColorStop(0.45, `rgba(255, 212, 148, ${alpha * 0.38})`);
    keyGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');

    ctx.save();
    ctx.globalCompositeOperation = 'soft-light';
    ctx.fillStyle = keyGrad;
    ctx.fillRect(0, 0, outW, outH);
    ctx.restore();
  }

  // Step 5: Optical Edge Vignette centered on the subject focus point
  if (settings.vignette > 0) {
    const innerR = Math.min(outW, outH) * 0.28;
    const outerR = diag * 0.68;
    const vigGrad = ctx.createRadialGradient(fx, fy, innerR, fx, fy, outerR);
    const maxAlpha = (settings.vignette / 100) * 0.88;

    vigGrad.addColorStop(0, 'rgba(0, 0, 0, 0)');
    vigGrad.addColorStop(0.5, `rgba(2, 9, 12, ${maxAlpha * 0.25})`);
    vigGrad.addColorStop(0.82, `rgba(2, 8, 11, ${maxAlpha * 0.68})`);
    vigGrad.addColorStop(1, `rgba(1, 5, 7, ${maxAlpha})`);

    ctx.save();
    ctx.fillStyle = vigGrad;
    ctx.fillRect(0, 0, outW, outH);
    ctx.restore();
  }
}
