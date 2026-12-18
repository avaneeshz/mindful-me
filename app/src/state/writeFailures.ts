/**
 * The changes the server just refused or never received, shown on screen
 * until the user retries or dismisses them. Kept in memory only: nothing about
 * a failed change is written to the device. A reload clears the list, and the
 * screen then shows what the server actually holds.
 *
 * No React in here. `useWriteFailures` is the hook that reads it.
 */
export interface WriteFailure {
  id: string
  /** One sentence naming the operation that failed, e.g. `Couldn't rename tile “Work”.` */
  title: string
  /** Why: the server's own reason when it gave one, otherwise the connection hint. */
  reason: string
  /** Re-runs the same change. Absent where a retry can't help (the server refused it). */
  retry?: () => void
}

/** The most notices shown at once: older ones drop off the end. */
export const MAX_WRITE_FAILURES = 4

let failures: readonly WriteFailure[] = []
const listeners = new Set<() => void>()

function emit(next: readonly WriteFailure[]): void {
  failures = next
  for (const listener of listeners) listener()
}

/** Adds a notice. The same title shown twice replaces the older one instead of stacking. */
export function reportWriteFailure(failure: Omit<WriteFailure, 'id'>): string {
  const id = crypto.randomUUID()
  const rest = failures.filter((f) => f.title !== failure.title)
  emit([{ ...failure, id }, ...rest].slice(0, MAX_WRITE_FAILURES))
  return id
}

export function dismissWriteFailure(id: string): void {
  if (!failures.some((f) => f.id === id)) return
  emit(failures.filter((f) => f.id !== id))
}

export function clearWriteFailures(): void {
  if (failures.length) emit([])
}

export function getWriteFailures(): readonly WriteFailure[] {
  return failures
}

export function subscribeWriteFailures(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}
