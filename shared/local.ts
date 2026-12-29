import type { Entry } from './catalog.js';

const DB_NAME = 'love-type-local';
const DB_VERSION = 1;
const META_STORE = 'metadata';
const FILE_STORE = 'files';
const MAX_FILE_BYTES = 20 * 1024 * 1024;
const EXTENSIONS = new Set(['ttf', 'otf', 'woff', 'woff2']);

type LocalRecord = {
  id: string;
  name: string;
  fileName: string;
  bytes: number;
  weight: number;
  style: 'normal' | 'italic';
  designer: string;
};

function makeId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const bytes = new Uint8Array(16);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') crypto.getRandomValues(bytes);
  else for (let i = 0; i < bytes.length; i += 1) bytes[i] = Math.floor(Math.random() * 256);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const h = [...bytes].map((n) => n.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

function openDb(): Promise<IDBDatabase> {
  if (typeof indexedDB === 'undefined') return Promise.reject(new Error('Private font storage is unavailable in this browser.'));
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(META_STORE)) db.createObjectStore(META_STORE, { keyPath: 'id' });
      if (!db.objectStoreNames.contains(FILE_STORE)) db.createObjectStore(FILE_STORE, { keyPath: 'id' });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Could not open private font storage.'));
    request.onblocked = () => reject(new Error('Private font storage is blocked by another open tab.'));
  });
}

function transactionDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error ?? new Error('Private font storage transaction was aborted.'));
    tx.onerror = () => reject(tx.error ?? new Error('Private font storage transaction failed.'));
  });
}

function requestValue<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Could not read private font storage.'));
  });
}

function inspectSfnt(buffer: ArrayBuffer): { name?: string; designer?: string; weight: number; style: 'normal' | 'italic' } {
  const b = new Uint8Array(buffer);
  const view = new DataView(buffer);
  const result: { name?: string; designer?: string; weight: number; style: 'normal' | 'italic' } = { weight: 400, style: 'normal' };
  if (b.length < 12) return result;
  const numTables = view.getUint16(4);
  if (numTables > 256 || 12 + numTables * 16 > b.length) return result;
  const tables = new Map<string, { offset: number; length: number }>();
  for (let i = 0; i < numTables; i += 1) {
    const p = 12 + i * 16;
    const tag = String.fromCharCode(...b.subarray(p, p + 4));
    const offset = view.getUint32(p + 8); const length = view.getUint32(p + 12);
    if (offset <= b.length && length <= b.length - offset) tables.set(tag, { offset, length });
  }
  const os2 = tables.get('OS/2');
  if (os2 && os2.length >= 8) {
    result.weight = Math.min(900, Math.max(100, view.getUint16(os2.offset + 4)));
    if (os2.length >= 64 && (view.getUint16(os2.offset + 62) & 1)) result.style = 'italic';
  }
  const head = tables.get('head');
  if (head && head.length >= 46 && (view.getInt16(head.offset + 44) & 2)) result.style = 'italic';
  const name = tables.get('name');
  if (name && name.length >= 6) {
    const n = name.offset; const count = view.getUint16(n + 2); const base = n + view.getUint16(n + 4);
    if (count <= 512 && n + 6 + count * 12 <= n + name.length) {
      const values = new Map<number, { value: string; rank: number }>();
      for (let i = 0; i < count; i += 1) {
        const p = n + 6 + i * 12; const platform = view.getUint16(p); const lang = view.getUint16(p + 4);
        const id = view.getUint16(p + 6); const len = view.getUint16(p + 8); const off = base + view.getUint16(p + 10);
        if (len > 4096 || off < base || off + len > n + name.length) continue;
        let value = '';
        if (platform === 0 || platform === 3) {
          const raw = b.subarray(off, off + len); const chars: number[] = [];
          for (let j = 0; j + 1 < raw.length; j += 2) chars.push((raw[j] << 8) | raw[j + 1]);
          value = String.fromCharCode(...chars).trim();
        } else value = new TextDecoder().decode(b.subarray(off, off + len)).trim();
        const rank = (platform === 3 ? 4 : platform === 0 ? 3 : 1) + (lang === 0x409 || lang === 0 ? 2 : 0);
        const previous = values.get(id);
        if (value && (!previous || rank > previous.rank)) values.set(id, { value, rank });
      }
      result.name = values.get(4)?.value || values.get(1)?.value;
      result.designer = values.get(9)?.value || undefined;
    }
  }
  return result;
}

function validateSignature(buffer: ArrayBuffer, ext: string): void {
  const b = new Uint8Array(buffer);
  if (b.length < 12) throw new TypeError('The file is too short to be a valid font.');
  const tag = String.fromCharCode(b[0], b[1], b[2], b[3]);
  const valid = ext === 'ttf' ? tag === '\0\x01\0\0' || tag === 'true'
    : ext === 'otf' ? tag === 'OTTO'
      : ext === 'woff' ? tag === 'wOFF'
        : tag === 'wOF2';
  if (!valid) throw new TypeError(`The file contents do not match the .${ext} font format.`);
}

async function decodeFont(buffer: ArrayBuffer, weight: number, style: 'normal' | 'italic'): Promise<void> {
  if (typeof FontFace === 'undefined') throw new Error('This browser cannot validate font files.');
  let face: FontFace;
  try { face = new FontFace(`love-type-check-${makeId()}`, buffer, { weight: String(weight), style }); }
  catch { throw new TypeError('The font file could not be decoded.'); }
  try { await face.load(); }
  catch { throw new TypeError('The font file is corrupt or could not be decoded.'); }
}

function asEntry(meta: LocalRecord): Entry {
  return {
    id: meta.id, name: meta.name, subsets: [], categories: [], weights: [meta.weight], axes: [],
    designers: meta.designer ? [meta.designer] : [], license: 'Local – personal use', licenseUrl: '', url: '',
    fileName: meta.fileName, bytes: meta.bytes, style: meta.style,
  };
}

export async function listLocal(): Promise<Entry[]> {
  const db = await openDb();
  try {
    const tx = db.transaction(META_STORE, 'readonly');
    const records = await requestValue(tx.objectStore(META_STORE).getAll()) as LocalRecord[];
    await transactionDone(tx);
    return records.sort((a, b) => a.name.localeCompare(b.name) || a.fileName.localeCompare(b.fileName) || a.id.localeCompare(b.id)).map(asEntry);
  } finally { db.close(); }
}

export async function addLocal(file: File): Promise<Entry> {
  if (!file || typeof file.name !== 'string' || typeof file.arrayBuffer !== 'function') throw new TypeError('Choose a font file from your device.');
  const match = /\.([^.]+)$/.exec(file.name);
  const ext = (match?.[1] ?? '').toLowerCase();
  if (!EXTENSIONS.has(ext)) throw new TypeError('Choose a .ttf, .otf, .woff, or .woff2 font file.');
  if (file.size < 1 || file.size > MAX_FILE_BYTES) throw new RangeError('Font file must be between 1 byte and 20 MB.');
  const buffer = await file.arrayBuffer();
  if (buffer.byteLength !== file.size || buffer.byteLength > MAX_FILE_BYTES) throw new RangeError('Font file size is invalid or exceeds 20 MB.');
  validateSignature(buffer, ext);
  const parsed = inspectSfnt(buffer);
  await decodeFont(buffer, parsed.weight, parsed.style);
  const basename = file.name.replace(/\.[^.]+$/, '').trim() || 'Imported font';
  const meta: LocalRecord = { id: makeId(), name: parsed.name || basename, fileName: file.name, bytes: file.size,
    weight: parsed.weight, style: parsed.style, designer: parsed.designer || '' };
  const db = await openDb();
  try {
    const tx = db.transaction([META_STORE, FILE_STORE], 'readwrite');
    tx.objectStore(META_STORE).add(meta);
    tx.objectStore(FILE_STORE).add({ id: meta.id, data: buffer });
    await transactionDone(tx);
  } finally { db.close(); }
  return asEntry(meta);
}

export async function readLocal(id: string): Promise<ArrayBuffer> {
  const db = await openDb();
  try {
    const tx = db.transaction(FILE_STORE, 'readonly');
    const record = await requestValue(tx.objectStore(FILE_STORE).get(id)) as { id: string; data: ArrayBuffer } | undefined;
    await transactionDone(tx);
    if (!record) throw new Error('That local font file was not found.');
    return record.data.slice(0);
  } finally { db.close(); }
}

export async function deleteLocal(id: string): Promise<void> {
  if (!id) throw new TypeError('A local font ID is required.');
  const db = await openDb();
  try {
    const tx = db.transaction([META_STORE, FILE_STORE], 'readwrite');
    tx.objectStore(META_STORE).delete(id);
    tx.objectStore(FILE_STORE).delete(id);
    await transactionDone(tx);
  } finally { db.close(); }
}
