import { describe, expect, it } from 'vitest';
import { gzipSync } from 'node:zlib';
import { readFileSync } from 'node:fs';
import { google } from './catalog';

describe('pinned Google Fonts catalogue', () => {
  it('contains every unique Google family and all Arabic subset families', () => {
    expect(google).toHaveLength(1961);
    expect(new Set(google.map((font) => font.id)).size).toBe(1961);
    expect(google.filter((font) => font.subsets.includes('arabic'))).toHaveLength(59);
    for (const id of ['ABeeZee', 'Scheherazade New', 'Noto Kufi Arabic', 'Bagel Fat One']) {
      expect(google.some((font) => font.id === id)).toBe(true);
    }
  });

  it('contains each font used by the Research gallery', () => {
    const galleryIds = ['Arvo', 'DM Serif Display', 'IBM Plex Mono', 'Inter', 'Libre Baskerville', 'Lora', 'Playfair Display', 'Roboto Slab', 'Source Sans 3', 'Space Grotesk', 'Space Mono', 'Work Sans'];
    const ids = new Set(google.map((font) => font.id));
    expect(galleryIds.filter((id) => !ids.has(id))).toEqual([]);
  });

  it('keeps real axes, defaults, weights, licences, and derivable source links', () => {
    const variable = google.find((font) => font.id === 'Roboto Flex');
    expect(variable?.axes).toContainEqual({ tag: 'wght', min: 100, max: 1000, default: 400 });
    expect(variable?.weights).toContain(100);
    expect(variable?.weights).toContain(1000);
    expect(google.find((font) => font.id === 'ABeeZee')?.license).toBe('OFL');
    expect(google.find((font) => font.id === 'Aclonica')?.license).toBe('Apache 2.0');
    for (const font of google) {
      expect(font.license).toMatch(/^(OFL|Apache 2\.0|UFL)$/);
      expect(font.licenseUrl).toMatch(/^(https:\/\/raw\.githubusercontent\.com\/google\/fonts\/main\/|https:\/\/www\.apache\.org\/licenses\/LICENSE-2\.0|https:\/\/openfontlicense\.org\/)/);
      expect(font.url).toMatch(/^https:\/\//);
      for (const axis of font.axes) {
        expect(axis.min).toBeLessThanOrEqual(axis.default);
        expect(axis.default).toBeLessThanOrEqual(axis.max);
      }
    }
    expect(google.filter((font) => font.adobe)).toHaveLength(3);
    expect(google.filter((font) => font.adobe).every((font) => font.url.startsWith('https://github.com/adobe-fonts/'))).toBe(true);
  });

  it('stays under the raw and gzip snapshot budgets', () => {
    const json = readFileSync('shared/catalog.json');
    expect(json.byteLength).toBeLessThan(250_000);
    expect(gzipSync(json).byteLength).toBeLessThan(100_000);
  });
});

