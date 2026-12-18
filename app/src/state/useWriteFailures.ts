import { useSyncExternalStore } from 'react'
import { getSavesInFlight, subscribeSavesInFlight } from './serverWrite'
import { getWriteFailures, subscribeWriteFailures, type WriteFailure } from './writeFailures'

/** The changes that just failed to save, newest first. Live. */
export function useWriteFailures(): readonly WriteFailure[] {
  return useSyncExternalStore(subscribeWriteFailures, getWriteFailures, getWriteFailures)
}

/** How many changes are on their way to the server right now. Live. */
export function useSavesInFlight(): number {
  return useSyncExternalStore(subscribeSavesInFlight, getSavesInFlight, getSavesInFlight)
}
