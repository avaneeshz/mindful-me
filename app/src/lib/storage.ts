import { isDeviceCacheKey } from '@/domain/storageRetention'
import { cacheGet, cacheKeys, cacheRemove, cacheSet, isDeviceCacheActive } from './deviceCache'

/**
 * The one device-storage adapter (MOBILE-READINESS.md MR-1). Synchronous and
 * fail-closed: a private-browsing tab, a full quota or storage blocked by
 * policy reads as "nothing stored" and drops the write, never throws. On a
 * future native app only this file changes (MMKV keeps it synchronous).
 *
 * Two stores behind one API: caches (`isDeviceCacheKey`) live in the large
 * device cache once it has started (`lib/deviceCache.ts`, IndexedDB); the rest
 * — the sign-in, unsynced changes, preferences — stays in `localStorage`, which
 * is small, so they always have room.
 *
 * New code stores through here, never `localStorage` directly.
 */

/** Cache keys go to the large device cache once it is running (`lib/deviceCache.ts`). */
function inDeviceCache(key: string): boolean {
  return isDeviceCacheActive() && isDeviceCacheKey(key)
}

export function readStoredJSON(key: string): unknown {
  try {
    const raw = readStoredText(key)
    return raw === null ? null : (JSON.parse(raw) as unknown)
  } catch {
    return null
  }
}

export function writeStoredJSON(key: string, value: unknown): void {
  tryWriteStoredJSON(key, value)
}

/**
 * Like `writeStoredJSON`, but tells the caller whether the write actually
 * landed — for data where "silently not saved" is itself something the user
 * must be warned about (the unsynced-changes ledger).
 */
export function tryWriteStoredJSON(key: string, value: unknown): boolean {
  try {
    const text = JSON.stringify(value)
    if (inDeviceCache(key)) {
      // Lands in memory at once; a refused save to disk is reported by the cache itself.
      cacheSet(key, text)
      return true
    }
    window.localStorage.setItem(key, text)
    return true
  } catch {
    return false
  }
}

/**
 * Whether this browser lets the app keep data at all: a private tab, "block all
 * cookies" or a content blocker can make storage unreadable or unwritable.
 * Writes and removes a throwaway key; never throws.
 */
export function canUseDeviceStorage(): boolean {
  const key = 'mindful-me:storage-probe'
  try {
    window.localStorage.setItem(key, '1')
    const ok = window.localStorage.getItem(key) === '1'
    window.localStorage.removeItem(key)
    return ok
  } catch {
    return false
  }
}

/** The stored text under `key`, or null when absent or unreadable. Never throws. */
export function readStoredText(key: string): string | null {
  if (inDeviceCache(key)) return cacheGet(key)
  try {
    return window.localStorage.getItem(key)
  } catch {
    return null
  }
}

/**
 * Stores `value` as-is, throwing the browser's own error when it is refused —
 * for callers that must react to a full device (the sign-in storage), not
 * silently drop the write.
 */
export function writeStoredTextOrThrow(key: string, value: string): void {
  window.localStorage.setItem(key, value)
}

/** Removes `key`. Never throws. */
export function removeStored(key: string): void {
  if (inDeviceCache(key)) return cacheRemove(key)
  try {
    window.localStorage.removeItem(key)
  } catch {
    // Nothing to do: an unreadable store has nothing to remove either.
  }
}

/** Every key this site has stored on the device (both stores), or none when storage is unreadable. Never throws. */
export function listStoredKeys(): string[] {
  const cached = isDeviceCacheActive() ? cacheKeys() : []
  try {
    const keys: string[] = [...cached]
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const key = window.localStorage.key(i)
      if (key !== null) keys.push(key)
    }
    return keys
  } catch {
    return cached
  }
}
