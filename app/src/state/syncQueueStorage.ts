import { tryWriteStoredJSON } from '@/lib/storage'
import { reportStoreWrite } from '@/lib/storageHealth'
import type { SyncQueue } from './syncQueue'

/**
 * Durable persistence for the retry queue (Bug C) — same fail-closed contract
 * as `localPersistence.ts`/`dismissedActivities.ts`: a private-browsing tab,
 * a full quota, or storage blocked by policy degrades to "nothing queued yet"
 * rather than crashing the app.
 *
 * Deliberately GLOBAL, not namespaced per calendar day like the board cache —
 * a queued write must survive both a reload AND navigating away from the day
 * it was made on (rule 12 lets a past day be edited any time, and the write
 * still needs to reach the server regardless of which day is on screen when
 * it finally does).
 */
export const SYNC_QUEUE_STORAGE_KEY = 'mindful-me:syncQueue:v1'
const STORAGE_KEY = SYNC_QUEUE_STORAGE_KEY

export function loadSyncQueue(): SyncQueue {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    return Array.isArray(parsed) ? (parsed as SyncQueue) : []
  } catch {
    return []
  }
}

export function saveSyncQueue(queue: SyncQueue): void {
  // In-memory queue state is still correct if this fails; only cross-reload
  // durability is lost, so the app tells the user instead of staying silent.
  reportStoreWrite('sync-queue', tryWriteStoredJSON(STORAGE_KEY, queue))
}
