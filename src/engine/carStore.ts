/** Player-uploaded car GLBs, kept in IndexedDB so they survive reloads (per browser). */
const DB = 'rod-cars'
const STORE = 'glb'

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1)
    req.onupgradeneeded = () => req.result.createObjectStore(STORE)
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

async function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open()
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE, mode)
    const r = fn(t.objectStore(STORE))
    r.onsuccess = () => resolve(r.result)
    r.onerror = () => reject(r.error)
  })
}

export const carStore = {
  async put(id: string, blob: Blob): Promise<void> {
    await tx('readwrite', s => s.put(blob, id))
  },
  async remove(id: string): Promise<void> {
    await tx('readwrite', s => s.delete(id))
  },
  async all(): Promise<Map<string, Blob>> {
    const out = new Map<string, Blob>()
    try {
      const keys = (await tx('readonly', s => s.getAllKeys())) as string[]
      for (const k of keys) {
        const b = (await tx('readonly', s => s.get(k))) as Blob | undefined
        if (b) out.set(k, b)
      }
    } catch {
      // IndexedDB unavailable (private mode): uploads just last for the session.
    }
    return out
  },
}
