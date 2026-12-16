import { isDeviceCacheKey } from '@/domain/storageRetention'
import { reportStoreWrite } from './storageHealth'

/**
 * The large device cache: board days, notes, checklists and the per-frame
 * button snapshots, kept in IndexedDB instead of `localStorage`.
 *
 * Why: `localStorage` holds about 5 MB per site, and a large setup filled it.
 * Then the browser refused to save the sign-in and the person was signed out at
 * the next reload. IndexedDB's allowance is a share of the device's disk, so
 * moving the caches here leaves `localStorage` with only small things.
 *
 * How (the same pattern as Linear's local cache): everything is read into
 * memory once at start (`initDeviceCache`, awaited before the app renders), so
 * reads stay synchronous and no screen has to change. Writes update memory at
 * once and are saved to IndexedDB right after, batched per tick. Other open
 * tabs are told about each write so their copy stays current.
 *
 * Until `initDeviceCache` succeeds — tests, a browser without IndexedDB, an
 * IndexedDB that does not answer — `isDeviceCacheActive()` is false and
 * `lib/storage.ts` keeps these keys in `localStorage` exactly as before.
 * Whatever a session wrote there is moved in at the next successful start.
 */
const DB_NAME = 'mindful-me-device-cache'
const STORE = 'entries'
const CHANNEL = 'mindful-me-device-cache'
/** How long start-up waits for IndexedDB before carrying on with `localStorage`. */
export const INIT_TIMEOUT_MS = 2000

let active = false
const memory = new Map<string, string>()
/** Writes not yet handed to IndexedDB; `null` = remove. */
const unsaved = new Map<string, string | null>()
let saving: Promise<void> | null = null
let db: IDBDatabase | null = null
let channel: BroadcastChannel | null = null

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1)
    request.onupgradeneeded = () => request.result.createObjectStore(STORE)
    request.onsuccess = () => {
      const opened = request.result
      // Safari can drop the connection while the app is in the background: reopen on next use.
      opened.onclose = () => {
        if (db === opened) db = null
      }
      resolve(opened)
    }
    request.onerror = () => reject(request.error)
    request.onblocked = () => reject(new Error('IndexedDB blocked'))
  })
}

/** Runs `work` in one transaction and resolves when it has committed. Reopens a dropped connection once. */
async function transact(mode: IDBTransactionMode, work: (store: IDBObjectStore) => void): Promise<void> {
  for (let attempt = 0; ; attempt += 1) {
    try {
      if (!db) db = await openDb()
      const tx = db.transaction(STORE, mode)
      await new Promise<void>((resolve, reject) => {
        tx.oncomplete = () => resolve()
        tx.onerror = () => reject(tx.error)
        tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'))
        work(tx.objectStore(STORE))
      })
      return
    } catch (error) {
      db = null
      if (attempt >= 1) throw error
    }
  }
}

function readAll(): Promise<Map<string, string>> {
  const entries = new Map<string, string>()
  return transact('readonly', (store) => {
    const cursor = store.openCursor()
    cursor.onsuccess = () => {
      const current = cursor.result
      if (!current) return
      if (typeof current.value === 'string') entries.set(String(current.key), current.value)
      current.continue()
    }
  }).then(() => entries)
}

/** The cache keys this session's `localStorage` still holds (older app versions, or a start without IndexedDB). */
function localCacheEntries(): Map<string, string> {
  const entries = new Map<string, string>()
  try {
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const key = window.localStorage.key(i)
      if (key === null || !isDeviceCacheKey(key)) continue
      const value = window.localStorage.getItem(key)
      if (value !== null) entries.set(key, value)
    }
  } catch {
    // Unreadable storage: nothing to move.
  }
  return entries
}

async function load(stillWanted: () => boolean): Promise<void> {
  const stored = await readAll()
  // Anything still in localStorage was written after (or instead of) the copy
  // here, so it wins. It is removed there only once it is safely saved here.
  const legacy = localCacheEntries()
  if (legacy.size > 0) {
    await transact('readwrite', (store) => {
      for (const [key, value] of legacy) store.put(value, key)
    })
    for (const [key, value] of legacy) stored.set(key, value)
    // Start-up gave up waiting and this session is using localStorage: leave it there.
    if (!stillWanted()) return
    try {
      for (const key of legacy.keys()) window.localStorage.removeItem(key)
    } catch {
      // Left behind: moved again (harmlessly) at the next start.
    }
  }
  if (!stillWanted()) return
  memory.clear()
  for (const [key, value] of stored) memory.set(key, value)
}

function listenToOtherTabs(): void {
  if (typeof BroadcastChannel === 'undefined') return
  channel = new BroadcastChannel(CHANNEL)
  channel.onmessage = (event: MessageEvent<{ key: string; value: string | null }>) => {
    const { key, value } = event.data ?? {}
    if (typeof key !== 'string') return
    if (value === null) memory.delete(key)
    else if (typeof value === 'string') memory.set(key, value)
  }
}

/**
 * Reads the cache into memory and moves any cache entries out of
 * `localStorage`. Resolves either way, within `timeoutMs`: on failure the app
 * simply keeps using `localStorage` for this session.
 */
export async function initDeviceCache(timeoutMs: number = INIT_TIMEOUT_MS): Promise<boolean> {
  if (active) return true
  if (typeof indexedDB === 'undefined' || typeof window === 'undefined') return false
  let timedOut = false
  const loaded = load(() => !timedOut).then(
    () => !timedOut,
    () => false,
  )
  const timeout = new Promise<boolean>((resolve) =>
    setTimeout(() => {
      timedOut = true
      resolve(false)
    }, timeoutMs),
  )
  active = await Promise.race([loaded, timeout])
  if (active) listenToOtherTabs()
  return active
}

/** Whether cache keys live here (true) or still in `localStorage` (false). */
export function isDeviceCacheActive(): boolean {
  return active
}

function scheduleSave(): void {
  if (saving) return
  saving = Promise.resolve().then(async () => {
    while (unsaved.size > 0) {
      const batch = new Map(unsaved)
      unsaved.clear()
      try {
        await transact('readwrite', (store) => {
          for (const [key, value] of batch) {
            if (value === null) store.delete(key)
            else store.put(value, key)
          }
        })
        reportStoreWrite('device-cache', true)
      } catch {
        // Memory still has it for this session; the app says the device is full.
        reportStoreWrite('device-cache', false)
      }
    }
    saving = null
  })
}

function announce(key: string, value: string | null): void {
  try {
    channel?.postMessage({ key, value })
  } catch {
    // Other tabs catch up at their next start.
  }
}

export function cacheGet(key: string): string | null {
  return memory.get(key) ?? null
}

export function cacheSet(key: string, value: string): void {
  memory.set(key, value)
  unsaved.set(key, value)
  scheduleSave()
  announce(key, value)
}

export function cacheRemove(key: string): void {
  if (!memory.has(key)) return
  memory.delete(key)
  unsaved.set(key, null)
  scheduleSave()
  announce(key, null)
}

export function cacheKeys(): string[] {
  return [...memory.keys()]
}

/** Resolves once every write so far is saved — awaited before a reload (frame switch). */
export async function flushDeviceCache(): Promise<void> {
  while (saving) await saving
}

/** Test seam: back to the not-started state. */
export function resetDeviceCacheForTests(): void {
  active = false
  memory.clear()
  unsaved.clear()
  saving = null
  db?.close()
  db = null
  channel?.close()
  channel = null
}
