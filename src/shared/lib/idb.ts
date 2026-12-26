export interface StoreConfig {
  name: string
  keyPath: string
  autoIncrement?: boolean
}

export function openDatabase(name: string, version: number, store: StoreConfig): Promise<IDBDatabase> {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(name, version)
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(store.name)) {
        request.result.createObjectStore(store.name, {
          keyPath: store.keyPath,
          autoIncrement: store.autoIncrement,
        })
      }
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

export function runTransaction<T>(
  db: IDBDatabase,
  storeName: string,
  mode: IDBTransactionMode,
  executor: (store: IDBObjectStore) => () => T,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const tx = db.transaction(storeName, mode)
    tx.onabort = () => reject(tx.error)
    tx.onerror = () => reject(tx.error)
    const getResult = executor(tx.objectStore(storeName))
    tx.oncomplete = () => resolve(getResult())
  })
}

export async function withDatabase<T>(
  name: string,
  version: number,
  store: StoreConfig,
  mode: IDBTransactionMode,
  executor: (objectStore: IDBObjectStore) => () => T,
): Promise<T> {
  const db = await openDatabase(name, version, store)
  try {
    return await runTransaction(db, store.name, mode, executor)
  } finally {
    db.close()
  }
}
