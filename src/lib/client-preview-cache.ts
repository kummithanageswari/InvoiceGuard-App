export interface CachedPreviewDocument {
  key: string;
  filename: string;
  mimeType: string;
  blob: Blob;
  storedAt: number;
}

const DB_NAME = 'invoiceguard_ephemeral_preview';
const STORE_NAME = 'documents';
const MAX_CACHED_DOCS = 8;

function openPreviewDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof window === 'undefined' || !('indexedDB' in window)) {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const request = window.indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'key' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Failed to open IndexedDB'));
  });
}

export async function saveEphemeralPreviewFile(
  fileHash: string,
  file: File
): Promise<void> {
  try {
    const db = await openPreviewDb();
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    store.put({
      key: fileHash,
      filename: file.name,
      mimeType: file.type,
      blob: file,
      storedAt: Date.now(),
    } satisfies CachedPreviewDocument);

    // Trim oldest entries beyond MAX_CACHED_DOCS
    const allReq = store.getAll();
    allReq.onsuccess = () => {
      const items = (allReq.result as CachedPreviewDocument[]) ?? [];
      if (items.length > MAX_CACHED_DOCS) {
        items
          .sort((a, b) => a.storedAt - b.storedAt)
          .slice(0, items.length - MAX_CACHED_DOCS)
          .forEach((old) => store.delete(old.key));
      }
    };

    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Failed to save preview'));
    });
    db.close();
  } catch {
    // Non-fatal: preview falls back to "Original document unavailable"
  }
}

export async function loadEphemeralPreviewFile(
  fileHash: string
): Promise<CachedPreviewDocument | null> {
  try {
    const db = await openPreviewDb();
    const tx = db.transaction(STORE_NAME, 'readonly');
    const store = tx.objectStore(STORE_NAME);
    const req = store.get(fileHash);
    const result = await new Promise<CachedPreviewDocument | null>((resolve, reject) => {
      req.onsuccess = () => resolve((req.result as CachedPreviewDocument | undefined) ?? null);
      req.onerror = () => reject(req.error ?? new Error('Failed to read preview'));
    });
    db.close();
    return result;
  } catch {
    return null;
  }
}

export async function computeBrowserSha256(file: File): Promise<string> {
  const buf = await file.arrayBuffer();
  const hashBuf = await window.crypto.subtle.digest('SHA-256', buf);
  return Array.from(new Uint8Array(hashBuf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}
