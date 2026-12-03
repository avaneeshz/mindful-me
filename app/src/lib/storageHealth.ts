import { persistRequestMayPrompt } from './browserInfo'
import { canUseDeviceStorage } from './storage'

/**
 * How safe this device's storage is, as far as the browser lets us know.
 * One module-level store (like `activityLogger`) so the layer that writes and
 * the screens that warn don't need a provider between them.
 *
 *  - `persistence` — whether the browser agreed to treat this site's data as
 *    protected from automatic clean-up. `unknown` until asked (and always for
 *    Firefox, which would show the user a prompt).
 *  - `ledgerSaveFailed` — the last attempt to save the unsynced-changes list on
 *    this device failed (storage full or blocked). Those changes are then only
 *    in memory and would be lost on reload.
 */
export type Persistence = 'granted' | 'denied' | 'unsupported' | 'unknown'

export interface StorageHealth {
  persistence: Persistence
  ledgerSaveFailed: boolean
  /** A write of the user's own entries to this device was refused (storage full or blocked). */
  deviceStorageFull: boolean
  /** The browser does not let the app keep any data (private tab, blocked cookies, content blocker). */
  storageBlocked: boolean
}

let health: StorageHealth = { persistence: 'unknown', ledgerSaveFailed: false, deviceStorageFull: false, storageBlocked: false }
/** Which stores last failed to write; the flag stays up while any of them is still failing. */
const failingStores = new Set<string>()
const listeners = new Set<() => void>()

function update(patch: Partial<StorageHealth>): void {
  const next = { ...health, ...patch }
  if (
    next.persistence === health.persistence &&
    next.ledgerSaveFailed === health.ledgerSaveFailed &&
    next.deviceStorageFull === health.deviceStorageFull &&
    next.storageBlocked === health.storageBlocked
  ) {
    return
  }
  health = next
  for (const listener of listeners) listener()
}

export function setLedgerSaveFailed(failed: boolean): void {
  update({ ledgerSaveFailed: failed })
}

/** Probes the browser's storage once the app starts, so a blocked browser is flagged before anything is lost. */
export function checkDeviceStorage(): void {
  update({ storageBlocked: !canUseDeviceStorage() })
}

/** Records whether the last write to `store` (a short name such as `day-cache`) landed on this device. */
export function reportStoreWrite(store: string, ok: boolean): void {
  if (ok) failingStores.delete(store)
  else failingStores.add(store)
  update({ deviceStorageFull: failingStores.size > 0 })
}

/**
 * Asks the browser to keep this site's data through low-storage clean-ups. It
 * is a request, not a promise: the answer is recorded so the app can warn when
 * it is "no". Safe to call repeatedly.
 */
export async function requestPersistentStorage(): Promise<void> {
  try {
    if (typeof navigator === 'undefined' || !navigator.storage?.persist) {
      update({ persistence: 'unsupported' })
      return
    }
    if (await navigator.storage.persisted?.()) {
      update({ persistence: 'granted' })
      return
    }
    if (persistRequestMayPrompt()) return // stays `unknown`: no surprise prompt
    update({ persistence: (await navigator.storage.persist()) ? 'granted' : 'denied' })
  } catch {
    update({ persistence: 'unsupported' })
  }
}

export function subscribeStorageHealth(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function getStorageHealth(): StorageHealth {
  return health
}

/** Test seam. */
export function resetStorageHealthForTests(): void {
  health = { persistence: 'unknown', ledgerSaveFailed: false, deviceStorageFull: false, storageBlocked: false }
  failingStores.clear()
}
