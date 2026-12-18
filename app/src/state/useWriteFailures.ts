import { useSyncExternalStore } from 'react'
import { getWriteFailures, subscribeWriteFailures, type WriteFailure } from './writeFailures'

/** The changes that just failed to save, newest first. Live. */
export function useWriteFailures(): readonly WriteFailure[] {
  return useSyncExternalStore(subscribeWriteFailures, getWriteFailures, getWriteFailures)
}
