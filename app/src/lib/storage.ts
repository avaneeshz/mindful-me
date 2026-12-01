/**
 * The one device-storage adapter (MOBILE-READINESS.md MR-1). Synchronous and
 * fail-closed: a private-browsing tab, a full quota or storage blocked by
 * policy reads as "nothing stored" and drops the write, never throws. On a
 * future native app only this file changes (MMKV keeps it synchronous).
 *
 * New code stores through here, never `localStorage` directly. The older
 * `*LocalStore.ts` files still call it themselves until MR-1 moves them over.
 */
export function readStoredJSON(key: string): unknown {
  try {
    const raw = window.localStorage.getItem(key)
    return raw === null ? null : (JSON.parse(raw) as unknown)
  } catch {
    return null
  }
}

export function writeStoredJSON(key: string, value: unknown): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value))
  } catch {
    // In-memory state is still correct; only cross-reload durability is lost.
  }
}

/**
 * Like `writeStoredJSON`, but tells the caller whether the write actually
 * landed — for data where "silently not saved" is itself something the user
 * must be warned about (the unsynced-changes ledger).
 */
export function tryWriteStoredJSON(key: string, value: unknown): boolean {
  try {
    window.localStorage.setItem(key, JSON.stringify(value))
    return true
  } catch {
    return false
  }
}

/**
 * Where the sign-in session is kept (Supabase's `auth.storage`). Normally
 * `localStorage`. On a device that is nearly out of space the browser refuses
 * writes; the library would then lose the session it had just renewed and the
 * person would meet the sign-in screen again. So a refused write first frees
 * the old value and retries, and if that still fails the session is held for
 * this page (memory) and this tab (sessionStorage) instead of being dropped.
 * `onFallback` is told, so the reason can be recorded.
 */
export function createSessionStorage(onFallback: (key: string, reason: string) => void = () => {}) {
  const held = new Map<string, string>()
  const local = (): Storage | null => {
    try {
      return window.localStorage
    } catch {
      return null
    }
  }
  const tab = (): Storage | null => {
    try {
      return window.sessionStorage
    } catch {
      return null
    }
  }
  return {
    getItem(key: string): string | null {
      // A value held here is newer than whatever the device refused to replace.
      if (held.has(key)) return held.get(key) ?? null
      try {
        return local()?.getItem(key) ?? tab()?.getItem(key) ?? null
      } catch {
        return null
      }
    },
    setItem(key: string, value: string): void {
      const store = local()
      try {
        store?.setItem(key, value)
        held.delete(key)
        return
      } catch {
        // fall through: free the old copy, then try once more
      }
      try {
        store?.removeItem(key)
        store?.setItem(key, value)
        held.delete(key)
        onFallback(key, 'Device storage refused the session; freed the old copy and saved it again')
        return
      } catch {
        // still refused
      }
      held.set(key, value)
      let reason = 'Device storage is full: the session is only held for this page'
      try {
        tab()?.setItem(key, value)
        reason = 'Device storage is full: the session is held for this tab only'
      } catch {
        // memory only
      }
      onFallback(key, reason)
    },
    removeItem(key: string): void {
      held.delete(key)
      try {
        local()?.removeItem(key)
      } catch {
        // nothing to free
      }
      try {
        tab()?.removeItem(key)
      } catch {
        // nothing to free
      }
    },
  }
}
