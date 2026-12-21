import type { TransferSummary } from '../types/shared.ts';

const DB_NAME = 'share_and_play_transfers';
const DB_VERSION = 1;
const STORE_TRANSFERS = 'transfers';
const STORE_CHUNKS = 'chunks';

export interface PersistedTransferRecord extends TransferSummary {
  receivedIndices: number[];
}

interface StoredChunkRecord {
  key: string; // `${transferUuid}:${chunkIndex}`
  transferUuid: string;
  chunkIndex: number;
  data: ArrayBuffer;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_TRANSFERS)) {
        db.createObjectStore(STORE_TRANSFERS, { keyPath: 'transferUuid' });
      }
      if (!db.objectStoreNames.contains(STORE_CHUNKS)) {
        const chunkStore = db.createObjectStore(STORE_CHUNKS, { keyPath: 'key' });
        chunkStore.createIndex('by_transfer', 'transferUuid', { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Failed to open IndexedDB'));
  });
}

export async function saveTransferMetadataIdb(record: PersistedTransferRecord): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_TRANSFERS, 'readwrite');
      tx.objectStore(STORE_TRANSFERS).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Graceful degradation if IndexedDB is restricted in private mode
  }
}

export async function loadAllTransfersIdb(): Promise<PersistedTransferRecord[]> {
  try {
    const db = await openDb();
    const rows = await new Promise<PersistedTransferRecord[]>((resolve, reject) => {
      const tx = db.transaction(STORE_TRANSFERS, 'readonly');
      const req = tx.objectStore(STORE_TRANSFERS).getAll();
      req.onsuccess = () => resolve((req.result as PersistedTransferRecord[]) || []);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return rows;
  } catch {
    return [];
  }
}

export async function saveChunkIdb(
  transferUuid: string,
  chunkIndex: number,
  data: ArrayBuffer
): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_CHUNKS, 'readwrite');
      const entry: StoredChunkRecord = {
        key: `${transferUuid}:${chunkIndex}`,
        transferUuid,
        chunkIndex,
        data,
      };
      tx.objectStore(STORE_CHUNKS).put(entry);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Best-effort persistence
  }
}

export async function getChunksForTransferIdb(
  transferUuid: string
): Promise<Map<number, ArrayBuffer>> {
  const map = new Map<number, ArrayBuffer>();
  try {
    const db = await openDb();
    const rows = await new Promise<StoredChunkRecord[]>((resolve, reject) => {
      const tx = db.transaction(STORE_CHUNKS, 'readonly');
      const idx = tx.objectStore(STORE_CHUNKS).index('by_transfer');
      const req = idx.getAll(IDBKeyRange.only(transferUuid));
      req.onsuccess = () => resolve((req.result as StoredChunkRecord[]) || []);
      req.onerror = () => reject(req.error);
    });
    for (const r of rows) {
      map.set(r.chunkIndex, r.data);
    }
    db.close();
  } catch {
    // Ignore
  }
  return map;
}

export async function deleteChunksForTransferIdb(transferUuid: string): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_CHUNKS, 'readwrite');
      const store = tx.objectStore(STORE_CHUNKS);
      const idx = store.index('by_transfer');
      const req = idx.openCursor(IDBKeyRange.only(transferUuid));
      req.onsuccess = () => {
        const cursor = req.result;
        if (cursor) {
          cursor.delete();
          cursor.continue();
        }
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Ignore
  }
}
