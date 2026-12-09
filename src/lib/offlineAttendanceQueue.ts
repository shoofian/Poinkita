'use client';

export interface OfflineQueuedScan {
  id: string;
  memberId: string;
  memberName?: string;
  scanMode: 'AUTO' | 'CHECK_IN' | 'CHECK_OUT';
  evidence?: string;
  timeZone: string;
  queuedAt: string;
}

const DB_NAME = 'poinkita_offline_db';
const DB_VERSION = 1;
const STORE_NAME = 'attendance_queue';
const FALLBACK_KEY = 'poinkita_offline_attendance_queue';

function openQueueDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof window === 'undefined' || !('indexedDB' in window)) {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = window.indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open IndexedDB'));
  });
}

function readFallbackQueue(): OfflineQueuedScan[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(FALLBACK_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeFallbackQueue(items: OfflineQueuedScan[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(FALLBACK_KEY, JSON.stringify(items));
  } catch {
    // ignore storage quota errors
  }
}

export async function enqueueOfflineScan(scan: OfflineQueuedScan): Promise<void> {
  try {
    const db = await openQueueDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(scan);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    const list = readFallbackQueue();
    list.push(scan);
    writeFallbackQueue(list);
  }
}

export async function getOfflineScans(): Promise<OfflineQueuedScan[]> {
  try {
    const db = await openQueueDb();
    const items = await new Promise<OfflineQueuedScan[]>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => resolve((req.result as OfflineQueuedScan[]) || []);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return items.sort((a, b) => a.queuedAt.localeCompare(b.queuedAt));
  } catch {
    return readFallbackQueue().sort((a, b) => a.queuedAt.localeCompare(b.queuedAt));
  }
}

export async function removeOfflineScan(id: string): Promise<void> {
  try {
    const db = await openQueueDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    const list = readFallbackQueue().filter((item) => item.id !== id);
    writeFallbackQueue(list);
  }
}

export async function countOfflineScans(): Promise<number> {
  const list = await getOfflineScans();
  return list.length;
}
