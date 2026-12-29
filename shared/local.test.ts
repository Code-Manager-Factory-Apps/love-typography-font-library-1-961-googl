import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { addLocal, deleteLocal, listLocal, readLocal } from './local.js';

type Row = { id: string; data?: ArrayBuffer };
const stores = new Map<string, Map<string, Row>>();

class FakeRequest<T> {
  onsuccess: (() => void) | null = null;
  onerror: (() => void) | null = null;
  error: Error | null = null;
  result!: T;
  run(value: T) { this.result = value; queueMicrotask(() => this.onsuccess?.()); }
}

class FakeTransaction {
  oncomplete: (() => void) | null = null;
  onabort: (() => void) | null = null;
  onerror: (() => void) | null = null;
  error: Error | null = null;
  constructor(names: string | string[]) {
    for (const n of Array.isArray(names) ? names : [names]) if (!stores.has(n)) stores.set(n, new Map());
    setTimeout(() => this.oncomplete?.(), 0);
  }
  objectStore(name: string) {
    const data = stores.get(name)!;
    return {
      add: (value: Row) => { data.set(value.id, value); return new FakeRequest<void>(); },
      delete: (id: string) => { data.delete(id); return new FakeRequest<void>(); },
      get: (id: string) => { const r = new FakeRequest<Row | undefined>(); r.run(data.get(id)); return r; },
      getAll: () => { const r = new FakeRequest<Row[]>(); r.run([...data.values()]); return r; },
    };
  }
}

class FakeDb {
  objectStoreNames = { contains: (name: string) => stores.has(name) };
  onclose: (() => void) | null = null;
  createObjectStore(name: string) { stores.set(name, new Map()); }
  transaction(names: string | string[]) { return new FakeTransaction(names) as unknown as IDBTransaction; }
  close() {}
}

class FakeIndexedDb {
  open() {
    const req = new FakeRequest<FakeDb>() as FakeRequest<FakeDb> & { onupgradeneeded?: () => void };
    const db = new FakeDb();
    queueMicrotask(() => { req.result = db; req.onupgradeneeded?.(); queueMicrotask(() => req.onsuccess?.()); });
    return req;
  }
}

function file(name: string, bytes: Uint8Array, size = bytes.length): File {
  return { name, size, arrayBuffer: async () => bytes.slice().buffer } as File;
}

function ttf(): Uint8Array {
  const b = new Uint8Array(16); b.set([0, 1, 0, 0]); b[5] = 1; return b;
}

describe('private local font store', () => {
  beforeEach(() => {
    stores.clear();
    vi.stubGlobal('indexedDB', new FakeIndexedDb());
    vi.stubGlobal('FontFace', class { async load() { return this; } });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('persists byte-identical fonts and keeps same-name imports distinct', async () => {
    const bytesA = ttf(); const bytesB = ttf(); bytesB[12] = 9;
    const first = await addLocal(file('Display.ttf', bytesA));
    const second = await addLocal(file('Display.ttf', bytesB));
    expect(first.id).not.toBe(second.id);
    expect(first.fileName).toBe('Display.ttf');
    expect(first.license).toBe('Local – personal use');
    expect(await listLocal()).toHaveLength(2);
    expect([...new Uint8Array(await readLocal(first.id))]).toEqual([...bytesA]);
    await deleteLocal(first.id);
    expect((await listLocal()).map((entry) => entry.id)).toEqual([second.id]);
    expect([...new Uint8Array(await readLocal(second.id))]).toEqual([...bytesB]);
  });

  it('rejects unsupported extensions, oversize files, and mismatched signatures', async () => {
    await expect(addLocal(file('font.zip', ttf()))).rejects.toThrow(/\.ttf/);
    await expect(addLocal(file('huge.ttf', ttf(), 20 * 1024 * 1024 + 1))).rejects.toThrow(/20 MB/);
    await expect(addLocal(file('broken.ttf', new Uint8Array(16)))).rejects.toThrow(/contents do not match/);
  });

  it('accepts each supported font signature', async () => {
    const cases: [string, number[]][] = [
      ['file.ttf', [0, 1, 0, 0]], ['file.otf', [0x4f, 0x54, 0x54, 0x4f]],
      ['file.woff', [0x77, 0x4f, 0x46, 0x46]], ['file.woff2', [0x77, 0x4f, 0x46, 0x32]],
    ];
    for (const [name, signature] of cases) {
      const bytes = new Uint8Array(16); bytes.set(signature);
      expect((await addLocal(file(name, bytes))).fileName).toBe(name);
    }
    expect(await listLocal()).toHaveLength(4);
  });

  it('rejects a font that the browser decoder cannot load', async () => {
    vi.stubGlobal('FontFace', class { async load() { throw new Error('bad font'); } });
    await expect(addLocal(file('broken.ttf', ttf()))).rejects.toThrow(/corrupt or could not be decoded/);
    expect(await listLocal()).toEqual([]);
  });
});
