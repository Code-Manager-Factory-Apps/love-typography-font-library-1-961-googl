import { fonts, loadFont } from '../../shared/fonts';
import { resolveDesign, type Design } from '../../shared/storage';

const SHEET_WIDTH = 800;
const SHEET_HEIGHT = 500;
const INSET = 40;
const CONTENT_WIDTH = SHEET_WIDTH - INSET * 2;
const CONTENT_HEIGHT = SHEET_HEIGHT - INSET * 2;

const PAPER = '#f6f5ef';
const INK = '#151513';
const ACCENT = '#ff5325';
const RULE = '#c9c8c0';

const ARABIC_RE = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/;

type LoadedFontResult = {
  family: string;
  css?: string;
  dataUrl?: string;
  weight?: number;
  style?: string;
};

type MeasuredLine = {
  text: string;
  width: number;
  x: number;
  y: number;
};

type SheetLayout = {
  lines: MeasuredLine[];
  ascent: number;
  descent: number;
  xHeight: number;
  centerX: number;
  centerY: number;
  isRtl: boolean;
  hasArabic: boolean;
  effectiveTracking: number;
  overflow: boolean;
};

const paintTokens = new WeakMap<HTMLCanvasElement, number>();

function validateDesignBounds(d: Design): Required<Design> {
  const resolved = resolveDesign(d);
  if (typeof resolved.text !== 'string' || resolved.text.length > 10_000) {
    throw new RangeError('Design text must be 10,000 characters or fewer.');
  }
  if (!Number.isFinite(resolved.size) || resolved.size < 12 || resolved.size > 180) {
    throw new RangeError('Type size must be between 12 and 180 px.');
  }
  if (!Number.isFinite(resolved.tracking) || resolved.tracking < -4 || resolved.tracking > 24) {
    throw new RangeError('Tracking must be between -4 and 24 px.');
  }
  if (!Number.isFinite(resolved.leading) || resolved.leading < 0.8 || resolved.leading > 2) {
    throw new RangeError('Leading must be between 0.8 and 2.');
  }
  if (!Number.isFinite(resolved.weight) || resolved.weight < 1 || resolved.weight > 1000) {
    throw new RangeError('Font weight must be between 1 and 1000.');
  }
  if (resolved.side !== 'en' && resolved.side !== 'ar') {
    throw new RangeError('Design side must be "en" or "ar".');
  }
  if (resolved.style !== 'normal' && resolved.style !== 'italic') {
    throw new RangeError('Font style must be "normal" or "italic".');
  }
  if (
    !Number.isFinite(resolved.angle) ||
    resolved.angle < 0 ||
    resolved.angle > 315 ||
    resolved.angle % 45 !== 0
  ) {
    throw new RangeError('Rotation angle must be a multiple of 45 from 0 to 315.');
  }
  if (!Number.isFinite(resolved.dx) || resolved.dx < -800 || resolved.dx > 800) {
    throw new RangeError('Horizontal offset must be between -800 and 800 px.');
  }
  if (!Number.isFinite(resolved.dy) || resolved.dy < -500 || resolved.dy > 500) {
    throw new RangeError('Vertical offset must be between -500 and 500 px.');
  }
  return resolved;
}

function getResolvedWeight(fontId: string, requestedWeight: number): number {
  const entry = fonts.find((f) => f.id === fontId);
  if (!entry || entry.weights.length === 0) return requestedWeight;
  if (entry.weights.includes(requestedWeight)) return requestedWeight;
  let best = entry.weights[0];
  let bestDiff = Math.abs(best - requestedWeight);
  for (const w of entry.weights) {
    const diff = Math.abs(w - requestedWeight);
    if (diff < bestDiff) {
      best = w;
      bestDiff = diff;
    }
  }
  return best;
}

function isPersonalFont(fontId: string): boolean {
  const entry = fonts.find((f) => f.id === fontId);
  if (entry) {
    const meta = entry as { fileName?: string; bytes?: number; license?: string };
    if (meta.fileName || typeof meta.bytes === 'number') return true;
    if (typeof meta.license === 'string' && /local|personal/i.test(meta.license)) return true;
  }
  return fontId.startsWith('local-');
}

function buildFontSpec(
  weight: number,
  style: 'normal' | 'italic',
  size: number,
  family: string,
): string {
  const prefix = style === 'italic' ? 'italic ' : '';
  return `${prefix}${weight} ${size}px "${family}"`;
}

async function waitForFontReady(
  family: string,
  weight: number,
  style: 'normal' | 'italic',
  size: number,
  text: string,
): Promise<void> {
  if (typeof document === 'undefined' || !document.fonts) return;
  try {
    if (typeof document.fonts.load === 'function') {
      await document.fonts.load(buildFontSpec(weight, style, size, family), text || 'Aa');
    }
    await document.fonts.ready;
  } catch {
    // Ignore FontFaceSet errors in restricted or mocked environments.
  }
}

function applyCasing(text: string, casing: Design['casing'], suppress: boolean): string {
  if (suppress || casing === 'none') return text;
  if (casing === 'uppercase') return text.toUpperCase();
  return text.toLowerCase();
}

function segmentGraphemes(text: string): string[] {
  if (typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function') {
    const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
    return Array.from(segmenter.segment(text), (s) => s.segment);
  }
  return Array.from(text);
}

function measureTrackedWidth(ctx: CanvasRenderingContext2D, text: string, tracking: number): number {
  if (!text) return 0;
  const baseWidth = ctx.measureText(text).width;
  if (tracking === 0) return baseWidth;
  const units = segmentGraphemes(text);
  return baseWidth + Math.max(0, units.length - 1) * tracking;
}

function breakLongWord(
  ctx: CanvasRenderingContext2D,
  word: string,
  tracking: number,
  maxWidth: number,
): string[] {
  const units = segmentGraphemes(word);
  const parts: string[] = [];
  let current = '';

  for (const unit of units) {
    const candidate = current + unit;
    if (current.length > 0 && measureTrackedWidth(ctx, candidate, tracking) > maxWidth) {
      parts.push(current);
      current = unit;
    } else {
      current = candidate;
    }
  }

  if (current) {
    parts.push(current);
  }
  return parts;
}

function wrapLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  tracking: number,
  maxWidth: number,
): string[] {
  const paragraphs = text.split(/\r?\n/);
  const lines: string[] = [];

  for (const para of paragraphs) {
    if (para === '') {
      lines.push('');
      continue;
    }

    const words = para.split(' ');
    let current = '';

    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (measureTrackedWidth(ctx, candidate, tracking) <= maxWidth) {
        current = candidate;
        continue;
      }

      if (current) {
        lines.push(current);
        current = '';
      }

      if (measureTrackedWidth(ctx, word, tracking) <= maxWidth) {
        current = word;
      } else {
        const broken = breakLongWord(ctx, word, tracking, maxWidth);
        for (let i = 0; i < broken.length - 1; i += 1) {
          lines.push(broken[i]);
        }
        current = broken[broken.length - 1] ?? '';
      }
    }

    if (current) {
      lines.push(current);
    }
  }

  return lines;
}

function checkTransformedOverflow(
  minX: number,
  maxX: number,
  minY: number,
  maxY: number,
  centerX: number,
  centerY: number,
  dx: number,
  dy: number,
  angle: number,
): boolean {
  const rad = (angle * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const corners: [number, number][] = [
    [minX, minY],
    [maxX, minY],
    [maxX, maxY],
    [minX, maxY],
  ];

  for (const [px, py] of corners) {
    const rx = px - centerX;
    const ry = py - centerY;
    const tx = centerX + dx + rx * cos - ry * sin;
    const ty = centerY + dy + rx * sin + ry * cos;
    if (
      tx < INSET - 0.5 ||
      tx > SHEET_WIDTH - INSET + 0.5 ||
      ty < INSET - 0.5 ||
      ty > SHEET_HEIGHT - INSET + 0.5
    ) {
      return true;
    }
  }
  return false;
}

function layoutSheet(
  ctx: CanvasRenderingContext2D,
  d: Required<Design>,
  family: string,
  resolvedWeight: number,
  resolvedStyle: 'normal' | 'italic',
): SheetLayout {
  const hasArabic = ARABIC_RE.test(d.text);
  const isRtl = d.side === 'ar' || hasArabic;
  const effectiveTracking = hasArabic || isRtl ? 0 : d.tracking;
  const transformed = applyCasing(d.text, d.casing, hasArabic || isRtl);

  ctx.font = buildFontSpec(resolvedWeight, resolvedStyle, d.size, family);
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  if ('direction' in ctx) {
    ctx.direction = isRtl ? 'rtl' : 'ltr';
  }

  const rawLines = wrapLines(ctx, transformed, effectiveTracking, CONTENT_WIDTH);

  const sampleMetrics = ctx.measureText(isRtl ? 'أبجد Hg' : 'Hg');
  const xMetrics = ctx.measureText('x');
  const ascent = sampleMetrics.actualBoundingBoxAscent > 0
    ? sampleMetrics.actualBoundingBoxAscent
    : d.size * 0.72;
  const descent = sampleMetrics.actualBoundingBoxDescent > 0
    ? sampleMetrics.actualBoundingBoxDescent
    : d.size * 0.22;
  const xHeight = xMetrics.actualBoundingBoxAscent > 0
    ? xMetrics.actualBoundingBoxAscent
    : d.size * 0.52;

  const lineHeight = d.size * d.leading;
  const firstBaselineY = INSET + ascent;

  const lines: MeasuredLine[] = rawLines.map((lineText, index) => {
    const width = measureTrackedWidth(ctx, lineText, effectiveTracking);
    let x = INSET;
    if (d.align === 'center') {
      x = INSET + (CONTENT_WIDTH - width) / 2;
    } else if (d.align === 'right') {
      x = INSET + CONTENT_WIDTH - width;
    }
    const y = firstBaselineY + index * lineHeight;
    return { text: lineText, width, x, y };
  });

  const minX = lines.length > 0 ? Math.min(...lines.map((l) => l.x)) : INSET;
  const maxX = lines.length > 0 ? Math.max(...lines.map((l) => l.x + l.width)) : INSET;
  const minY = lines.length > 0 ? lines[0].y - ascent : INSET;
  const maxY = lines.length > 0 ? lines[lines.length - 1].y + descent : INSET + ascent + descent;

  const centerX = (minX + maxX) / 2;
  const centerY = (minY + maxY) / 2;

  const overflow = lines.length > 0 && checkTransformedOverflow(
    minX,
    maxX,
    minY,
    maxY,
    centerX,
    centerY,
    d.dx,
    d.dy,
    d.angle,
  );

  return {
    lines,
    ascent,
    descent,
    xHeight,
    centerX,
    centerY,
    isRtl,
    hasArabic,
    effectiveTracking,
    overflow,
  };
}

function applyBlockTransform(
  ctx: CanvasRenderingContext2D,
  layout: SheetLayout,
  dx: number,
  dy: number,
  angle: number,
): void {
  if (dx === 0 && dy === 0 && angle === 0) return;
  ctx.translate?.(layout.centerX + dx, layout.centerY + dy);
  if (angle !== 0) {
    ctx.rotate?.((angle * Math.PI) / 180);
  }
  ctx.translate?.(-layout.centerX, -layout.centerY);
}

function drawGuides(
  ctx: CanvasRenderingContext2D,
  d: Required<Design>,
  layout: SheetLayout,
): void {
  ctx.save();
  ctx.lineWidth = 1;

  // Fixed inset margin box
  ctx.strokeStyle = RULE;
  ctx.strokeRect(INSET + 0.5, INSET + 0.5, CONTENT_WIDTH - 1, CONTENT_HEIGHT - 1);

  // Physical alignment anchor line
  const alignX = d.align === 'center'
    ? SHEET_WIDTH / 2
    : d.align === 'right'
      ? SHEET_WIDTH - INSET
      : INSET;
  ctx.strokeStyle = 'rgba(255, 83, 37, 0.35)';
  ctx.beginPath();
  ctx.moveTo(alignX + 0.5, INSET);
  ctx.lineTo(alignX + 0.5, SHEET_HEIGHT - INSET);
  ctx.stroke();

  applyBlockTransform(ctx, layout, d.dx, d.dy, d.angle);

  const guideLines = layout.lines.length > 0
    ? layout.lines
    : [{ text: '', width: 0, x: alignX, y: INSET + layout.ascent }];

  for (const line of guideLines) {
    if (line.y - layout.ascent > SHEET_HEIGHT - INSET) break;

    ctx.strokeStyle = RULE;
    ctx.beginPath();
    ctx.moveTo(INSET, line.y - layout.ascent);
    ctx.lineTo(SHEET_WIDTH - INSET, line.y - layout.ascent);
    ctx.moveTo(INSET, line.y + layout.descent);
    ctx.lineTo(SHEET_WIDTH - INSET, line.y + layout.descent);
    ctx.stroke();

    ctx.save();
    ctx.setLineDash([4, 4]);
    ctx.strokeStyle = 'rgba(255, 83, 37, 0.55)';
    ctx.beginPath();
    ctx.moveTo(INSET, line.y - layout.xHeight);
    ctx.lineTo(SHEET_WIDTH - INSET, line.y - layout.xHeight);
    ctx.stroke();
    ctx.restore();

    ctx.strokeStyle = ACCENT;
    ctx.beginPath();
    ctx.moveTo(INSET, line.y);
    ctx.lineTo(SHEET_WIDTH - INSET, line.y);
    ctx.stroke();

    ctx.fillStyle = ACCENT;
    ctx.fillRect(line.x - 2, line.y - 2, 4, 4);
  }

  ctx.restore();
}

function drawTextLines(
  ctx: CanvasRenderingContext2D,
  d: Required<Design>,
  family: string,
  resolvedWeight: number,
  resolvedStyle: 'normal' | 'italic',
  layout: SheetLayout,
): void {
  ctx.save();
  ctx.beginPath();
  ctx.rect(INSET, INSET, CONTENT_WIDTH, CONTENT_HEIGHT);
  ctx.clip();

  applyBlockTransform(ctx, layout, d.dx, d.dy, d.angle);

  ctx.font = buildFontSpec(resolvedWeight, resolvedStyle, d.size, family);
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  if ('direction' in ctx) {
    ctx.direction = layout.isRtl ? 'rtl' : 'ltr';
  }
  ctx.fillStyle = INK;

  for (const line of layout.lines) {
    if (!line.text) continue;
    if (layout.effectiveTracking === 0 || layout.isRtl || layout.hasArabic) {
      ctx.fillText(line.text, line.x, line.y);
    } else {
      let cx = line.x;
      for (const unit of segmentGraphemes(line.text)) {
        ctx.fillText(unit, cx, line.y);
        cx += ctx.measureText(unit).width + layout.effectiveTracking;
      }
    }
  }

  ctx.restore();
}

function renderToCanvas(
  canvas: HTMLCanvasElement,
  d: Required<Design>,
  family: string,
  resolvedWeight: number,
  resolvedStyle: 'normal' | 'italic',
  scale: number,
  includeGuides: boolean,
  transparent = false,
): SheetLayout {
  const targetWidth = Math.round(SHEET_WIDTH * scale);
  const targetHeight = Math.round(SHEET_HEIGHT * scale);
  if (canvas.width !== targetWidth) canvas.width = targetWidth;
  if (canvas.height !== targetHeight) canvas.height = targetHeight;

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not acquire 2D canvas context.');
  }

  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  if (transparent) {
    ctx.clearRect?.(0, 0, SHEET_WIDTH, SHEET_HEIGHT);
  } else {
    ctx.fillStyle = PAPER;
    ctx.fillRect(0, 0, SHEET_WIDTH, SHEET_HEIGHT);
  }

  const layout = layoutSheet(ctx, d, family, resolvedWeight, resolvedStyle);
  if (includeGuides && !transparent) {
    drawGuides(ctx, d, layout);
  }
  drawTextLines(ctx, d, family, resolvedWeight, resolvedStyle, layout);

  return layout;
}

function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function getFontFormat(dataUrl: string): 'woff2' | 'opentype' | 'truetype' {
  if (dataUrl.startsWith('data:font/otf')) return 'opentype';
  if (dataUrl.startsWith('data:font/ttf')) return 'truetype';
  return 'woff2';
}

function escapeCssFamily(family: string): string {
  return family.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

function buildSvgDocument(
  d: Required<Design>,
  loaded: LoadedFontResult,
  resolvedWeight: number,
  resolvedStyle: 'normal' | 'italic',
  layout: SheetLayout,
  personalArtworkUrl?: string,
): string {
  const svgNs = 'http://www.w3.org/2000/svg';
  const doc = document.implementation.createDocument(svgNs, 'svg', null);
  const svg = doc.documentElement;

  svg.setAttribute('xmlns', svgNs);
  svg.setAttribute('viewBox', `0 0 ${SHEET_WIDTH} ${SHEET_HEIGHT}`);
  svg.setAttribute('width', String(SHEET_WIDTH));
  svg.setAttribute('height', String(SHEET_HEIGHT));

  const defs = doc.createElementNS(svgNs, 'defs');
  const clipPath = doc.createElementNS(svgNs, 'clipPath');
  clipPath.setAttribute('id', 'sheet-inset');
  const clipRect = doc.createElementNS(svgNs, 'rect');
  clipRect.setAttribute('x', String(INSET));
  clipRect.setAttribute('y', String(INSET));
  clipRect.setAttribute('width', String(CONTENT_WIDTH));
  clipRect.setAttribute('height', String(CONTENT_HEIGHT));
  clipPath.appendChild(clipRect);
  defs.appendChild(clipPath);

  if (!personalArtworkUrl) {
    const cssText = loaded.css?.trim()
      ? loaded.css
      : loaded.dataUrl
        ? `@font-face { font-family: '${escapeCssFamily(loaded.family)}'; src: url('${loaded.dataUrl}') format('${getFontFormat(loaded.dataUrl)}'); font-weight: ${resolvedWeight}; font-style: ${resolvedStyle}; }`
        : '';
    if (cssText) {
      const style = doc.createElementNS(svgNs, 'style');
      style.setAttribute('type', 'text/css');
      style.textContent = cssText;
      defs.appendChild(style);
    }
  }
  svg.appendChild(defs);

  const bg = doc.createElementNS(svgNs, 'rect');
  bg.setAttribute('width', String(SHEET_WIDTH));
  bg.setAttribute('height', String(SHEET_HEIGHT));
  bg.setAttribute('fill', PAPER);
  svg.appendChild(bg);

  if (personalArtworkUrl) {
    const image = doc.createElementNS(svgNs, 'image');
    image.setAttribute('href', personalArtworkUrl);
    image.setAttribute('x', '0');
    image.setAttribute('y', '0');
    image.setAttribute('width', String(SHEET_WIDTH));
    image.setAttribute('height', String(SHEET_HEIGHT));
    svg.appendChild(image);
    return `<?xml version="1.0" encoding="UTF-8"?>\n${new XMLSerializer().serializeToString(svg)}`;
  }

  const clipGroup = doc.createElementNS(svgNs, 'g');
  clipGroup.setAttribute('clip-path', 'url(#sheet-inset)');

  const group = doc.createElementNS(svgNs, 'g');
  group.setAttribute('fill', INK);
  group.setAttribute('font-family', `'${escapeCssFamily(loaded.family)}'`);
  group.setAttribute('font-size', String(d.size));
  group.setAttribute('font-weight', String(resolvedWeight));
  group.setAttribute('font-style', resolvedStyle);
  group.setAttribute('direction', layout.isRtl ? 'rtl' : 'ltr');
  group.setAttribute('unicode-bidi', 'embed');
  if (layout.effectiveTracking !== 0) {
    group.setAttribute('letter-spacing', `${layout.effectiveTracking}px`);
  }
  if (d.dx !== 0 || d.dy !== 0 || d.angle !== 0) {
    const tx = (layout.centerX + d.dx).toFixed(2);
    const ty = (layout.centerY + d.dy).toFixed(2);
    const negX = (-layout.centerX).toFixed(2);
    const negY = (-layout.centerY).toFixed(2);
    group.setAttribute('transform', `translate(${tx} ${ty}) rotate(${d.angle}) translate(${negX} ${negY})`);
  }

  for (const line of layout.lines) {
    if (!line.text) continue;
    const textEl = doc.createElementNS(svgNs, 'text');
    let anchorX = line.x;
    let textAnchor = 'start';
    if (layout.isRtl) {
      if (d.align === 'center') {
        anchorX = line.x + line.width / 2;
        textAnchor = 'middle';
      } else if (d.align === 'right') {
        anchorX = line.x + line.width;
        textAnchor = 'start';
      } else {
        anchorX = line.x;
        textAnchor = 'end';
      }
    }
    textEl.setAttribute('x', anchorX.toFixed(2));
    textEl.setAttribute('y', line.y.toFixed(2));
    textEl.setAttribute('text-anchor', textAnchor);
    textEl.setAttribute('direction', layout.isRtl ? 'rtl' : 'ltr');
    textEl.setAttribute('unicode-bidi', 'embed');
    textEl.setAttribute('xml:space', 'preserve');
    textEl.textContent = line.text;
    group.appendChild(textEl);
  }

  clipGroup.appendChild(group);
  svg.appendChild(clipGroup);
  return `<?xml version="1.0" encoding="UTF-8"?>\n${new XMLSerializer().serializeToString(svg)}`;
}

async function resolveLoadedFont(
  d: Required<Design>,
): Promise<LoadedFontResult> {
  const loader = loadFont as unknown as (
    id: string,
    weight: number,
    style?: 'normal' | 'italic',
    text?: string,
  ) => Promise<LoadedFontResult>;
  return loader(d.font, d.weight, d.style, d.text);
}

export async function paint(
  canvas: HTMLCanvasElement,
  d: Design,
  onError?: (message: string) => void,
): Promise<void> {
  const resolved = validateDesignBounds(d);
  const token = (paintTokens.get(canvas) ?? 0) + 1;
  paintTokens.set(canvas, token);

  let loaded: LoadedFontResult;
  try {
    loaded = await resolveLoadedFont(resolved);
  } catch (error) {
    if (paintTokens.get(canvas) !== token) {
      return;
    }
    onError?.(error instanceof Error ? error.message : String(error));
    loaded = { family: 'Arial', css: '', weight: resolved.weight, style: resolved.style };
  }

  if (paintTokens.get(canvas) !== token) {
    return;
  }

  const resolvedWeight = loaded.weight ?? getResolvedWeight(resolved.font, resolved.weight);
  const resolvedStyle: 'normal' | 'italic' =
    loaded.style === 'italic' || loaded.style === 'normal' ? loaded.style : resolved.style;

  await waitForFontReady(loaded.family, resolvedWeight, resolvedStyle, resolved.size, resolved.text);
  if (paintTokens.get(canvas) !== token) {
    return;
  }

  const dpr = typeof window !== 'undefined'
    ? Math.max(1, Math.min(window.devicePixelRatio || 1, 2))
    : 1;

  const layout = renderToCanvas(
    canvas,
    resolved,
    loaded.family,
    resolvedWeight,
    resolvedStyle,
    dpr,
    resolved.guides,
  );
  if (layout.overflow) {
    throw new RangeError('Text overflows the 800x500 sheet.');
  }
}

export async function download(d: Design, format: 'svg' | 'png'): Promise<void> {
  const resolved = validateDesignBounds(d);
  const loaded = await resolveLoadedFont(resolved);

  const resolvedWeight = loaded.weight ?? getResolvedWeight(resolved.font, resolved.weight);
  const resolvedStyle: 'normal' | 'italic' =
    loaded.style === 'italic' || loaded.style === 'normal' ? loaded.style : resolved.style;

  await waitForFontReady(loaded.family, resolvedWeight, resolvedStyle, resolved.size, resolved.text);

  const offscreen = document.createElement('canvas');
  const personal = format === 'svg' && isPersonalFont(resolved.font);
  const layout = renderToCanvas(
    offscreen,
    resolved,
    loaded.family,
    resolvedWeight,
    resolvedStyle,
    2,
    false,
    personal,
  );
  if (layout.overflow) {
    throw new RangeError('Text overflows the 800x500 sheet and cannot be exported.');
  }

  if (format === 'png') {
    const blob = await new Promise<Blob>((resolve, reject) => {
      offscreen.toBlob((result) => {
        if (result) resolve(result);
        else reject(new Error('Failed to encode PNG export.'));
      }, 'image/png');
    });
    triggerBlobDownload(blob, 'typolab-sheet.png');
    return;
  }

  const personalArtworkUrl = personal ? offscreen.toDataURL('image/png') : undefined;
  const svgText = buildSvgDocument(
    resolved,
    loaded,
    resolvedWeight,
    resolvedStyle,
    layout,
    personalArtworkUrl,
  );
  const blob = new Blob([svgText], { type: 'image/svg+xml;charset=utf-8' });
  triggerBlobDownload(blob, 'typolab-sheet.svg');
}
