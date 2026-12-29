import { bundled, extras } from './bundled.ts';
import { google, type Entry } from './catalog.ts';
import {
  detectFontFormat,
  evictFontCache,
  getOrFetchCss,
  getOrFetchFontBytes,
  type CachedFaceDescriptor,
} from './fontCache.ts';
import { addLocal, deleteLocal, listLocal, readLocal } from './local.ts';

export type { Entry } from './catalog.ts';

export type LoadedFont = {
  family: string;
  css: string;
  weight: number;
  style: string;
  dataUrl?: string;
};

type RegisteredFacePart = {
  weightDesc: string;
  style: 'normal' | 'italic';
  unicodeRange?: string;
  dataUri: string;
  format: string;
  fontFace?: FontFace;
};

// Only use trusted axis tags and bounds from the catalogue.
function coordinates(entry: Entry, values: Record<string, number>) {
  return entry.axes.filter(axis => axis.tag !== 'wght').map(axis => {
    const n = values[axis.tag];
    const value = Number.isFinite(n) ? Math.min(axis.max, Math.max(axis.min, n)) : axis.default;
    return [axis.tag, value] as const;
  });
}

type FontSlot = {
  alias: string;
  parts: Map<string, RegisteredFacePart>;
  pendingParts: Map<string, Promise<RegisteredFacePart>>;
};

const baseEntries: Entry[] = [];
const baseEntriesById = new Map<string, Entry>();
for (const entry of [...extras, ...google]) {
  if (!baseEntriesById.has(entry.id)) {
    baseEntriesById.set(entry.id, entry);
    baseEntries.push(entry);
  }
}

let localEntries: Entry[] = [];
export const fonts: Entry[] = [...baseEntries];
let snapshot: Entry[] = [...fonts];

const listeners = new Set<() => void>();
const slots = new Map<string, FontSlot>();
const registeredFacesById = new Map<string, Set<FontFace>>();
let aliasCounter = 0;

function syncCatalog(): void {
  fonts.splice(0, fonts.length, ...localEntries, ...baseEntries);
  snapshot = [...fonts];
}

function notify(): void {
  for (const listener of [...listeners]) {
    listener();
  }
}

export const ready: Promise<void> = (async () => {
  try {
    localEntries = await listLocal();
    syncCatalog();
    notify();
  } catch {
    // Keep seeded catalog usable when IndexedDB is unavailable or blocked.
  }
})();

export function subscribe(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function getFonts(): Entry[] {
  return snapshot;
}

function makeSafeAlias(id: string, weight: number, style: string): string {
  const slug = id.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'font';
  aliasCounter += 1;
  return `love-type-${slug}-${weight}-${style}-${aliasCounter}`;
}

function getSlot(fontId: string, weight: number, style: 'normal' | 'italic', variation = ''): FontSlot {
  const key = `${fontId}::${weight}::${style}::${variation}`;
  let slot = slots.get(key);
  if (!slot) {
    slot = {
      alias: makeSafeAlias(fontId, weight, style),
      parts: new Map(),
      pendingParts: new Map(),
    };
    slots.set(key, slot);
  }
  return slot;
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function formatWeightDesc(range: [number, number]): string {
  return range[0] === range[1] ? String(range[0]) : `${range[0]} ${range[1]}`;
}

function buildCssRule(alias: string, part: RegisteredFacePart, variation = ''): string {
  const settings = variation ? ` font-variation-settings: ${variation};` : '';
  const rangeLine = part.unicodeRange ? ` unicode-range: ${part.unicodeRange};` : '';
  return `@font-face { font-family: '${alias}'; font-style: ${part.style}; font-weight: ${part.weightDesc};${rangeLine}${settings} src: url('${part.dataUri}') format('${part.format}'); }`;
}

async function registerFace(
  fontId: string,
  alias: string,
  buffer: ArrayBuffer,
  weightDesc: string,
  style: 'normal' | 'italic',
  unicodeRange?: string,
  variationSettings?: string,
): Promise<FontFace | undefined> {
  if (typeof FontFace === 'undefined' || typeof document === 'undefined' || !document.fonts) {
    return undefined;
  }
  const descriptors: FontFaceDescriptors = {
    weight: weightDesc,
    style,
  };
  if (variationSettings) Object.assign(descriptors, { variationSettings });
  if (unicodeRange) {
    descriptors.unicodeRange = unicodeRange;
  }
  const face = new FontFace(alias, buffer.slice(0), descriptors);
  await face.load();
  document.fonts.add(face);
  let tracked = registeredFacesById.get(fontId);
  if (!tracked) {
    tracked = new Set();
    registeredFacesById.set(fontId, tracked);
  }
  tracked.add(face);
  return face;
}

async function awaitDocumentFontsLoad(
  alias: string,
  weight: number,
  style: 'normal' | 'italic',
  text: string,
): Promise<void> {
  if (typeof document === 'undefined' || !document.fonts || typeof document.fonts.load !== 'function') {
    return;
  }
  const prefix = style === 'italic' ? 'italic ' : '';
  await document.fonts.load(`${prefix}${weight} 16px "${alias}"`, text || 'Aa');
}

function parseUnicodeRange(raw: string): [number, number][] {
  const ranges: [number, number][] = [];
  for (const token of raw.split(',')) {
    const cleaned = token.trim().toUpperCase();
    if (!cleaned.startsWith('U+')) continue;
    const body = cleaned.slice(2);
    if (body.includes('?')) {
      const start = Number.parseInt(body.replaceAll('?', '0'), 16);
      const end = Number.parseInt(body.replaceAll('?', 'F'), 16);
      if (Number.isFinite(start) && Number.isFinite(end)) ranges.push([start, end]);
    } else if (body.includes('-')) {
      const [a, b] = body.split('-', 2);
      const start = Number.parseInt(a, 16);
      const end = Number.parseInt(b, 16);
      if (Number.isFinite(start) && Number.isFinite(end)) ranges.push([start, end]);
    } else {
      const point = Number.parseInt(body, 16);
      if (Number.isFinite(point)) ranges.push([point, point]);
    }
  }
  return ranges;
}

function parseCssFaces(cssText: string): CachedFaceDescriptor[] {
  const faces: CachedFaceDescriptor[] = [];
  const blockRegex = /@font-face\s*\{([^}]*)\}/gi;
  let match: RegExpExecArray | null;
  while ((match = blockRegex.exec(cssText)) !== null) {
    const body = match[1];
    const srcMatch = /src:\s*[^;]*url\((['"]?)([^)'"]+\.woff2[^)'"]*)\1\)/i.exec(body)
      || /src:\s*[^;]*url\((['"]?)([^)'"]+)\1\)/i.exec(body);
    if (!srcMatch?.[2]) continue;

    const styleMatch = /font-style:\s*(normal|italic)/i.exec(body);
    const faceStyle: 'normal' | 'italic' = styleMatch?.[1]?.toLowerCase() === 'italic' ? 'italic' : 'normal';

    const weightMatch = /font-weight:\s*(\d+)(?:\s+(\d+))?/i.exec(body);
    const w1 = weightMatch ? Number.parseInt(weightMatch[1], 10) : 400;
    const w2 = weightMatch?.[2] ? Number.parseInt(weightMatch[2], 10) : w1;

    const rangeMatch = /unicode-range:\s*([^;]+)/i.exec(body);
    const unicodeRange = rangeMatch ? rangeMatch[1].trim() : '';
    const unicodeRanges = unicodeRange ? parseUnicodeRange(unicodeRange) : [[0, 0x10ffff] as [number, number]];

    faces.push({
      weightRange: [Math.min(w1, w2), Math.max(w1, w2)],
      style: faceStyle,
      unicodeRange,
      unicodeRanges,
      srcUrl: srcMatch[2],
    });
  }
  return faces;
}

function collectCodepoints(text: string): number[] {
  const seen = new Set<number>();
  for (const ch of text || 'Aa') {
    const cp = ch.codePointAt(0);
    if (cp !== undefined) seen.add(cp);
  }
  if (seen.size === 0) seen.add(0x41);
  return [...seen];
}

function faceCoversCodepoint(face: CachedFaceDescriptor, cp: number): boolean {
  if (!face.unicodeRanges.length) return true;
  for (const [start, end] of face.unicodeRanges) {
    if (cp >= start && cp <= end) return true;
  }
  return false;
}

function selectFacesForText(
  faces: CachedFaceDescriptor[],
  text: string,
  style: 'normal' | 'italic',
): CachedFaceDescriptor[] {
  const styleMatches = faces.filter((f) => f.style === style);
  const pool = styleMatches.length > 0 ? styleMatches : faces;
  const codepoints = collectCodepoints(text);
  const selected = new Map<string, CachedFaceDescriptor>();

  for (const cp of codepoints) {
    for (const face of pool) {
      if (faceCoversCodepoint(face, cp)) {
        selected.set(face.srcUrl, face);
      }
    }
  }

  if (selected.size === 0 && pool.length > 0) {
    const latinFallback = pool.find((f) => faceCoversCodepoint(f, 0x41)) ?? pool[0];
    selected.set(latinFallback.srcUrl, latinFallback);
  }

  return [...selected.values()];
}

function nearestWeight(weights: number[], requested: number): number {
  const list = weights.length > 0 ? weights : [400];
  if (list.includes(requested)) return requested;
  let best = list[0];
  let bestDiff = Math.abs(best - requested);
  for (const w of list) {
    const diff = Math.abs(w - requested);
    if (diff < bestDiff) {
      best = w;
      bestDiff = diff;
    }
  }
  return best;
}

function resolveGoogleWeight(entry: Entry, requested: number): number {
  const wghtAxis = entry.axes?.find((a) => a.tag === 'wght');
  if (wghtAxis) {
    return Math.min(wghtAxis.max, Math.max(wghtAxis.min, Math.round(requested)));
  }
  return nearestWeight(entry.weights, requested);
}

async function ensureSlotPart(
  fontId: string,
  slot: FontSlot,
  key: string,
  loader: () => Promise<{ buffer: ArrayBuffer; weightDesc: string; style: 'normal' | 'italic'; unicodeRange?: string }>,
  evictUrl?: string,
  variationSettings?: string,
): Promise<RegisteredFacePart> {
  const existing = slot.parts.get(key);
  if (existing) return existing;

  const pending = slot.pendingParts.get(key);
  if (pending) return pending;

  const task = (async (): Promise<RegisteredFacePart> => {
    const { buffer, weightDesc, style, unicodeRange } = await loader();
    const detected = detectFontFormat(buffer);
    if (!detected) {
      if (evictUrl) await evictFontCache(evictUrl);
      throw new TypeError(`Invalid font binary for "${fontId}".`);
    }
    try {
      const fontFace = await registerFace(fontId, slot.alias, buffer, weightDesc, style, unicodeRange, variationSettings);
      const dataUri = `data:${detected.mime};base64,${arrayBufferToBase64(buffer)}`;
      const part: RegisteredFacePart = {
        weightDesc,
        style,
        unicodeRange,
        dataUri,
        format: detected.format,
        fontFace,
      };
      slot.parts.set(key, part);
      return part;
    } catch (err) {
      if (evictUrl) await evictFontCache(evictUrl);
      throw err;
    }
  })().finally(() => {
    slot.pendingParts.delete(key);
  });

  slot.pendingParts.set(key, task);
  return task;
}

async function loadBundledFont(
  id: string,
  requestedWeight: number,
  requestedStyle: 'normal' | 'italic',
  text: string,
  axes: Record<string, number>,
): Promise<LoadedFont> {
  const faces = bundled[id];
  const styleFaces = faces.filter((f) => f.style === requestedStyle);
  const candidates = styleFaces.length > 0 ? styleFaces : faces;
  const variableFace = candidates.find((f) => f.weight === 0);
  const chosen = variableFace ?? candidates.reduce((best, cur) => (
    Math.abs(cur.weight - requestedWeight) < Math.abs(best.weight - requestedWeight) ? cur : best
  ));

  const catalogEntry = baseEntriesById.get(id);
  const wghtAxis = catalogEntry?.axes?.find((a) => a.tag === 'wght');
  const resolvedStyle = chosen.style;
  let resolvedWeight: number;
  let weightDesc: string;

  if (chosen.weight === 0) {
    const min = wghtAxis?.min ?? 100;
    const max = wghtAxis?.max ?? 900;
    resolvedWeight = Math.min(max, Math.max(min, requestedWeight));
    weightDesc = `${min} ${max}`;
  } else {
    resolvedWeight = chosen.weight;
    weightDesc = String(chosen.weight);
  }

  const variation = catalogEntry ? coordinates(catalogEntry, axes)
    .map(([tag, value]) => `"${tag}" ${value}`).join(', ') : '';
  const slot = getSlot(id, chosen.weight === 0 ? 0 : resolvedWeight, resolvedStyle, variation);
  const part = await ensureSlotPart(
    id,
    slot,
    chosen.url,
    async () => ({
      buffer: await getOrFetchFontBytes(chosen.url),
      weightDesc,
      style: resolvedStyle,
    }),
    chosen.url,
    variation,
  );

  await awaitDocumentFontsLoad(slot.alias, resolvedWeight, resolvedStyle, text);
  return {
    family: slot.alias,
    css: buildCssRule(slot.alias, part, variation),
    weight: resolvedWeight,
    style: resolvedStyle,
    dataUrl: part.dataUri,
  };
}

async function loadLocalFont(entry: Entry, text: string): Promise<LoadedFont> {
  const resolvedWeight = entry.weights[0] ?? 400;
  const resolvedStyle: 'normal' | 'italic' = entry.style === 'italic' ? 'italic' : 'normal';
  const slot = getSlot(entry.id, resolvedWeight, resolvedStyle);
  const part = await ensureSlotPart(
    entry.id,
    slot,
    entry.id,
    async () => ({
      buffer: await readLocal(entry.id),
      weightDesc: String(resolvedWeight),
      style: resolvedStyle,
    }),
  );

  await awaitDocumentFontsLoad(slot.alias, resolvedWeight, resolvedStyle, text);
  return {
    family: slot.alias,
    css: buildCssRule(slot.alias, part),
    weight: resolvedWeight,
    style: resolvedStyle,
    dataUrl: part.dataUri,
  };
}

async function fetchGoogleCssFaces(cssUrl: string): Promise<CachedFaceDescriptor[]> {
  const res = await fetch(cssUrl);
  if (!res.ok) {
    const err = new Error(`Failed to fetch stylesheet (${res.status}).`) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }
  return parseCssFaces(await res.text());
}

async function loadGoogleFont(
  entry: Entry,
  requestedWeight: number,
  requestedStyle: 'normal' | 'italic',
  text: string,
  axes: Record<string, number>,
): Promise<LoadedFont> {
  const resolvedWeight = resolveGoogleWeight(entry, requestedWeight);
  const familyParam = encodeURIComponent(entry.name).replaceAll('%20', '+');

  let resolvedStyle: 'normal' | 'italic' = requestedStyle;
  const settings = coordinates(entry, axes);
  const cssRequest = (italic: boolean) => {
    const params = new Map<string, number>(settings);
    params.set('wght', resolvedWeight);
    if (italic) params.set('ital', 1);
    // CSS2 orders lowercase registered tags before uppercase custom tags.
    const tags = [...params.keys()].sort((a, b) =>
      Number(/^[A-Z]/.test(a)) - Number(/^[A-Z]/.test(b)) || (a < b ? -1 : a > b ? 1 : 0));
    return `https://fonts.googleapis.com/css2?family=${familyParam}:${tags.join(',')}@${tags.map(tag => params.get(tag)).join(',')}&display=swap`;
  };
  let cssUrl = cssRequest(resolvedStyle === 'italic');

  let faces: CachedFaceDescriptor[];
  try {
    faces = await getOrFetchCss(cssUrl, fetchGoogleCssFaces);
  } catch (err) {
    if (resolvedStyle === 'italic' && (err as { status?: number })?.status === 400) {
      resolvedStyle = 'normal';
      cssUrl = cssRequest(false);
      faces = await getOrFetchCss(cssUrl, fetchGoogleCssFaces);
    } else {
      throw err;
    }
  }

  const matchedFaces = selectFacesForText(faces, text, resolvedStyle);
  const actualStyle = matchedFaces[0]?.style ?? resolvedStyle;
  const slot = getSlot(entry.id, resolvedWeight, actualStyle, cssUrl);

  const loadedParts = await Promise.all(
    matchedFaces.map((face) => ensureSlotPart(
      entry.id,
      slot,
      face.srcUrl,
      async () => ({
        buffer: await getOrFetchFontBytes(face.srcUrl),
        weightDesc: formatWeightDesc(face.weightRange),
        style: face.style,
        unicodeRange: face.unicodeRange || undefined,
      }),
      face.srcUrl,
    )),
  );

  await awaitDocumentFontsLoad(slot.alias, resolvedWeight, actualStyle, text);
  const allParts = [...slot.parts.values()];
  const css = allParts.map((part) => buildCssRule(slot.alias, part)).join('\n');

  return {
    family: slot.alias,
    css,
    weight: resolvedWeight,
    style: actualStyle,
    dataUrl: loadedParts[0]?.dataUri ?? allParts[0]?.dataUri,
  };
}

export async function loadFont(
  id: string,
  weight = 400,
  style: 'normal' | 'italic' = 'normal',
  text = 'Aa',
  axes: Record<string, number> = {},
): Promise<LoadedFont> {
  if (!id) {
    throw new Error('A font ID is required.');
  }
  const normalizedWeight = Number.isFinite(weight) ? Math.round(weight) : 400;
  const normalizedStyle: 'normal' | 'italic' = style === 'italic' ? 'italic' : 'normal';
  const sampleText = text || 'Aa';

  if (bundled[id]?.length) {
    return loadBundledFont(id, normalizedWeight, normalizedStyle, sampleText, axes);
  }

  let localEntry = localEntries.find((e) => e.id === id);
  if (!localEntry && !baseEntriesById.has(id)) {
    await ready;
    localEntry = localEntries.find((e) => e.id === id);
  }

  if (localEntry) {
    return loadLocalFont(localEntry, sampleText);
  }

  const catalogEntry = baseEntriesById.get(id);
  if (!catalogEntry) {
    throw new Error(`Unknown font "${id}".`);
  }

  return loadGoogleFont(catalogEntry, normalizedWeight, normalizedStyle, sampleText, axes);
}

export async function uploadFont(file: File): Promise<string> {
  await ready;
  const entry = await addLocal(file);
  localEntries = [...localEntries.filter((e) => e.id !== entry.id), entry].sort(
    (a, b) => a.name.localeCompare(b.name)
      || (a.fileName ?? '').localeCompare(b.fileName ?? '')
      || a.id.localeCompare(b.id),
  );
  syncCatalog();
  notify();
  return entry.id;
}

export async function removeFont(id: string): Promise<void> {
  await ready;
  await deleteLocal(id);

  const tracked = registeredFacesById.get(id);
  if (tracked && typeof document !== 'undefined' && document.fonts) {
    for (const face of tracked) {
      document.fonts.delete(face);
    }
  }
  registeredFacesById.delete(id);

  const prefix = `${id}::`;
  for (const key of [...slots.keys()]) {
    if (key.startsWith(prefix)) {
      slots.delete(key);
    }
  }

  localEntries = localEntries.filter((e) => e.id !== id);
  syncCatalog();
  notify();
}
