import { selectDisposableKeys } from '@/domain/storageRetention'
import { getFrame } from '@/lib/frame'
import { localDateISO } from '@/lib/localTime'
import { listStoredKeys, readStoredText, removeStored } from '@/lib/storage'
import { PENDING_WRITES_STORAGE_KEY } from './pendingWritesStorage'
import { SYNC_QUEUE_STORAGE_KEY } from './syncQueueStorage'

/** Stores holding changes the server has not confirmed yet: the two queues and every outbox. */
function isUnsyncedStore(key: string): boolean {
  return key === SYNC_QUEUE_STORAGE_KEY || key === PENDING_WRITES_STORAGE_KEY || key.includes(':outbox')
}

/** An unsynced store with nothing in it (absent, `[]` or `{}`). Unreadable text counts as not empty. */
function isEmptyStore(text: string | null): boolean {
  if (text === null) return true
  try {
    const parsed: unknown = JSON.parse(text)
    if (parsed === null) return true
    if (Array.isArray(parsed)) return parsed.length === 0
    return typeof parsed === 'object' && Object.keys(parsed).length === 0
  } catch {
    return false
  }
}

/**
 * Removes the device caches `domain/storageRetention.ts` says are safe to drop,
 * and returns how many it removed. Routine (on start) keeps the caches bounded;
 * `urgent` (a save was just refused for lack of space) clears more. Never throws.
 */
export function freeDeviceStorage(options: { urgent: boolean; serverBacked: boolean }, now: Date = new Date()): number {
  const keys = listStoredKeys()
  const unsyncedText = keys.filter(isUnsyncedStore).map(readStoredText)
  const disposable = selectDisposableKeys({
    keys,
    todayISO: localDateISO(now),
    urgent: options.urgent,
    serverBacked: options.serverBacked,
    unsyncedText: unsyncedText.filter((text): text is string => text !== null),
    nothingPending: unsyncedText.every(isEmptyStore),
    currentFrame: getFrame(),
  })
  for (const key of disposable) removeStored(key)
  return disposable.length
}
