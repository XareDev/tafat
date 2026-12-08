import type { ReportKind } from "./types";

/**
 * Offline report queue.
 *
 * A fire cuts the mobile network before it reaches the village. If the citizen
 * presses "Envoyer" with one bar of signal, the report must not evaporate.
 * We store it in IndexedDB, tell the user it is saved, and replay it the moment
 * the browser reports connectivity again. The server scores it then, with the
 * weather of that moment — a queued report is late, and the UI must not pretend
 * it was instant.
 */

export interface QueuedPayload {
  anonId: string;
  lat: number;
  lng: number;
  accuracyM: number;
  deviceLat?: number;
  deviceLng?: number;
  kind: ReportKind;
  text: string;
  media?: {
    hasVideo: boolean;
    videoHash?: string;
    durationS?: number;
    frameDataUrl?: string;
  };
}

interface QueuedRow {
  id?: number;
  queuedAt: number;
  payload: QueuedPayload;
}

const DB_NAME = "tafat-offline";
const DB_VERSION = 1;
const STORE = "reports";

function openDb(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    if (typeof indexedDB === "undefined") return resolve(null);
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) {
        db.createObjectStore(STORE, { keyPath: "id", autoIncrement: true });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => resolve(null);
  });
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

function requestResult<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function queueReport(payload: QueuedPayload): Promise<boolean> {
  const db = await openDb();
  if (!db) return false;
  try {
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).add({ queuedAt: Date.now(), payload } satisfies QueuedRow);
    await txDone(tx);
    return true;
  } catch {
    return false;
  } finally {
    db.close();
  }
}

export async function queuedCount(): Promise<number> {
  const db = await openDb();
  if (!db) return 0;
  try {
    const tx = db.transaction(STORE, "readonly");
    return await requestResult(tx.objectStore(STORE).count());
  } catch {
    return 0;
  } finally {
    db.close();
  }
}

/** statuses that will never succeed on retry — drop them instead of looping */
const PERMANENT = new Set([400, 404, 409, 413, 422]);

/**
 * Sends everything queued, oldest first. Successful or permanently-rejected
 * rows are deleted; transient failures (offline, 5xx, 429) stay for later.
 */
export async function flushQueue(): Promise<{ sent: number; failed: number; remaining: number }> {
  const db = await openDb();
  if (!db) return { sent: 0, failed: 0, remaining: 0 };

  let sent = 0;
  let failed = 0;
  let remaining = 0;

  try {
    const readTx = db.transaction(STORE, "readonly");
    const rows = await requestResult<QueuedRow[]>(readTx.objectStore(STORE).getAll());
    rows.sort((a, b) => a.queuedAt - b.queuedAt);

    for (const row of rows) {
      if (row.id == null) continue;
      let drop = false;
      try {
        const res = await fetch("/api/reports", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(row.payload),
        });
        if (res.ok) {
          sent += 1;
          drop = true;
        } else if (PERMANENT.has(res.status)) {
          drop = true; // a bad report should not block the rest of the queue
        } else {
          failed += 1;
          remaining += 1;
        }
      } catch {
        failed += 1;
        remaining += 1;
      }

      if (drop) {
        const delTx = db.transaction(STORE, "readwrite");
        delTx.objectStore(STORE).delete(row.id);
        await txDone(delTx);
      }
    }

    return { sent, failed, remaining };
  } catch {
    return { sent, failed, remaining };
  } finally {
    db.close();
  }
}
