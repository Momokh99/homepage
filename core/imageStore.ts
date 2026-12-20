const DB_NAME = 'homepage'
const STORE = 'backgrounds'
const KEY = 'background'
const VIDEO_KEY = 'video'

let dbPromise: Promise<IDBDatabase> | null = null

function requestToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

function openDB(): Promise<IDBDatabase> {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1)
      req.onupgradeneeded = () => {
        req.result.createObjectStore(STORE)
      }
      req.onsuccess = () => {
        req.result.onversionchange = () => {
          req.result.close()
          dbPromise = null
        }
        resolve(req.result)
      }
      req.onerror = () => {
        dbPromise = null
        reject(req.error)
      }
    })
  }
  return dbPromise
}

export async function saveImageBlob(blob: Blob): Promise<void> {
  const db = await openDB()
  const store = db.transaction(STORE, 'readwrite').objectStore(STORE)
  await requestToPromise(store.put(blob, KEY))
}

export async function loadImageBlob(): Promise<Blob | undefined> {
  const db = await openDB()
  const store = db.transaction(STORE).objectStore(STORE)
  return requestToPromise<Blob | undefined>(store.get(KEY))
}

export async function saveVideoBlob(blob: Blob): Promise<void> {
  const db = await openDB()
  const store = db.transaction(STORE, 'readwrite').objectStore(STORE)
  await requestToPromise(store.put(blob, VIDEO_KEY))
}

export async function loadVideoBlob(): Promise<Blob | undefined> {
  const db = await openDB()
  const store = db.transaction(STORE).objectStore(STORE)
  return requestToPromise<Blob | undefined>(store.get(VIDEO_KEY))
}

export async function deleteVideoBlob(): Promise<void> {
  const db = await openDB()
  const store = db.transaction(STORE, 'readwrite').objectStore(STORE)
  await requestToPromise(store.delete(VIDEO_KEY))
}
