type Snapshot<T> = { expires: number; items: T[] };
const storeName = "snapshots";

// Keep the two public catalogs separate so each can be restored as soon as it is ready.
function openDatabase() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("bizia-lunchmap-public", 1);
    request.onupgradeneeded = () => request.result.createObjectStore(storeName);
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error("IndexedDB upgrade blocked"));
    request.onsuccess = () => resolve(request.result);
  });
}

export async function readSnapshot<T>(key: string): Promise<Snapshot<T> | undefined> {
  const db = await openDatabase();
  try {
    return await new Promise<Snapshot<T> | undefined>((resolve, reject) => {
      const store = db.transaction(storeName, "readwrite").objectStore(storeName);
      const request = store.get(key);
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const saved: Snapshot<T> | undefined = request.result;
        if (saved && saved.expires > Date.now() && Array.isArray(saved.items)) {
          resolve(saved);
        } else {
          if (saved) store.delete(key);
          resolve(undefined);
        }
      };
    });
  } finally {
    db.close();
  }
}

export async function writeSnapshot<T>(key: string, snapshot: Snapshot<T>) {
  const db = await openDatabase();
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction(storeName, "readwrite");
      transaction.oncomplete = () => resolve();
      transaction.onabort = () => reject(transaction.error);
      transaction.objectStore(storeName).put(snapshot, key);
    });
  } finally {
    db.close();
  }
}
