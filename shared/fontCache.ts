export type CachedFaceDescriptor = {
  weightRange: [number, number];
  style: 'normal' | 'italic';
  unicodeRange: string;
  unicodeRanges: [number, number][];
  srcUrl: string;
};

type StylesheetRecord = {
  url: string;
  faces: CachedFaceDescriptor[];
  updatedAt: number;
};

type FontRecord = {
  url: string;
  buffer: ArrayBuffer;
  updatedAt: number;
};

const DB_NAME = 'love-type-cache';
const DB_VERSION = 1;
const CSS_STORE = 'stylesheets';
const FONT_STORE = 'fonts';

const memoryCss = new Map<string, CachedFaceDescriptor[]>();
const memoryFonts = new Map<string, ArrayBuffer>();
const pendingCss = new Map<string, Promise<CachedFaceDescriptor[]>>();
const pendingFonts = new Map<string, Promise<ArrayBuffer>>();

export function detectFontFormat(buffer: ArrayBuffer): {
  mime: 'font/woff2' | 'font/woff' | 'font/otf' | 'font/ttf';
  format: 'woff2' | 'woff' | 'opentype' | 'truetype';
} | null {
  const bytes = new Uint8Array(buffer);
  if (bytes.length < 12) return null;
  const tag = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]);
  if (tag === 'wOF2') return { mime: 'font/woff2', format: 'woff2' };
  if (tag === 'wOFF') return { mime: 'font/woff', format: 'woff' };
  if (tag === 'OTTO') return { mime: 'font/otf', format: 'opentype' };
  if (
    (bytes[0] === 0x00 && bytes[1] === 0x01 && bytes[2] === 0x00 && bytes[3] === 0x00)
    || tag === 'true'
  ) {
    return { mime: 'font/ttf', format: 'truetype' };
  }
  return null;
}

export function isValidFontBuffer(buffer: ArrayBuffer): boolean {
  return detectFontFormat(buffer) !== null;
}

function openCacheDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(CSS_STORE)) {
          db.createObjectStore(CSS_STORE, { keyPath: 'url' });
        }
        if (!db.objectStoreNames.contains(FONT_STORE)) {
          db.createObjectStore(FONT_STORE, { keyPath: 'url' });
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
      request.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function readRecord<T>(storeName: string, key: string): Promise<T | null> {
  return openCacheDb().then((db) => {
    if (!db) return null;
    return new Promise<T | null>((resolve) => {
      try {
        const tx = db.transaction(storeName, 'readonly');
        const req = tx.objectStore(storeName).get(key);
        req.onsuccess = () => resolve((req.result as T | undefined) ?? null);
        req.onerror = () => resolve(null);
        tx.oncomplete = () => db.close();
        tx.onabort = () => { db.close(); resolve(null); };
        tx.onerror = () => { db.close(); resolve(null); };
      } catch {
        db.close();
        resolve(null);
      }
    });
  });
}

function writeRecord<T>(storeName: string, record: T): Promise<void> {
  return openCacheDb().then((db) => {
    if (!db) return;
    return new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(storeName, 'readwrite');
        tx.objectStore(storeName).put(record);
        tx.oncomplete = () => { db.close(); resolve(); };
        tx.onabort = () => { db.close(); resolve(); };
        tx.onerror = () => { db.close(); resolve(); };
      } catch {
        db.close();
        resolve();
      }
    });
  });
}

function deleteRecord(storeName: string, key: string): Promise<void> {
  return openCacheDb().then((db) => {
    if (!db) return;
    return new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(storeName, 'readwrite');
        tx.objectStore(storeName).delete(key);
        tx.oncomplete = () => { db.close(); resolve(); };
        tx.onabort = () => { db.close(); resolve(); };
        tx.onerror = () => { db.close(); resolve(); };
      } catch {
        db.close();
        resolve();
      }
    });
  });
}

function withAbort<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return promise;
  if (signal.aborted) {
    return Promise.reject(new DOMException('The operation was aborted.', 'AbortError'));
  }
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => {
      reject(new DOMException('The operation was aborted.', 'AbortError'));
    };
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(
      (value) => {
        signal.removeEventListener('abort', onAbort);
        resolve(value);
      },
      (err) => {
        signal.removeEventListener('abort', onAbort);
        reject(err);
      },
    );
  });
}

export async function evictCssCache(url: string): Promise<void> {
  memoryCss.delete(url);
  await deleteRecord(CSS_STORE, url);
}

export async function evictFontCache(url: string): Promise<void> {
  memoryFonts.delete(url);
  await deleteRecord(FONT_STORE, url);
}

export function getOrFetchCss(
  url: string,
  fetcher: (cssUrl: string) => Promise<CachedFaceDescriptor[]>,
  signal?: AbortSignal,
): Promise<CachedFaceDescriptor[]> {
  const existing = pendingCss.get(url);
  if (existing) return withAbort(existing, signal);

  const task = (async (): Promise<CachedFaceDescriptor[]> => {
    const inMemory = memoryCss.get(url);
    if (inMemory && inMemory.length > 0) return inMemory;

    const cached = await readRecord<StylesheetRecord>(CSS_STORE, url);
    if (cached?.faces && Array.isArray(cached.faces) && cached.faces.length > 0) {
      memoryCss.set(url, cached.faces);
      return cached.faces;
    }

    const faces = await fetcher(url);
    if (!faces.length) {
      throw new Error('No @font-face descriptors found in stylesheet.');
    }

    memoryCss.set(url, faces);
    await writeRecord<StylesheetRecord>(CSS_STORE, {
      url,
      faces,
      updatedAt: Date.now(),
    });
    return faces;
  })()
    .catch(async (err) => {
      await evictCssCache(url);
      throw err;
    })
    .finally(() => {
      pendingCss.delete(url);
    });

  pendingCss.set(url, task);
  return withAbort(task, signal);
}

export function getOrFetchFontBytes(
  url: string,
  signal?: AbortSignal,
): Promise<ArrayBuffer> {
  const existing = pendingFonts.get(url);
  if (existing) return withAbort(existing, signal);

  const task = (async (): Promise<ArrayBuffer> => {
    const inMemory = memoryFonts.get(url);
    if (inMemory && isValidFontBuffer(inMemory)) {
      return inMemory.slice(0);
    }

    const cached = await readRecord<FontRecord>(FONT_STORE, url);
    if (cached?.buffer && isValidFontBuffer(cached.buffer)) {
      const copy = cached.buffer.slice(0);
      memoryFonts.set(url, copy);
      return copy.slice(0);
    }
    if (cached) {
      await evictFontCache(url);
    }

    const res = await fetch(url);
    if (!res.ok) {
      throw new Error(`Failed to fetch font binary (${res.status}).`);
    }
    const buffer = await res.arrayBuffer();
    if (!isValidFontBuffer(buffer)) {
      throw new TypeError('Downloaded font binary failed header validation.');
    }

    const storedCopy = buffer.slice(0);
    memoryFonts.set(url, storedCopy);
    await writeRecord<FontRecord>(FONT_STORE, {
      url,
      buffer: storedCopy,
      updatedAt: Date.now(),
    });
    return storedCopy.slice(0);
  })()
    .catch(async (err) => {
      await evictFontCache(url);
      throw err;
    })
    .finally(() => {
      pendingFonts.delete(url);
    });

  pendingFonts.set(url, task);
  return withAbort(task, signal);
}
