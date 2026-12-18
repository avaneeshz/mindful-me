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

/**
 * The most notices drawn at once. Every failure is kept, never dropped: past
 * this many the screen shows a "N more didn't save" line with Retry all, so no
 * change loses its only way back.
 */
export const MAX_WRITE_FAILURES = 4

let failures: readonly WriteFailure[] = []
const listeners = new Set<() => void>()

function emit(next: readonly WriteFailure[]): void {
  failures = next
  for (const listener of listeners) listener()
}

/**
 * Adds a notice, newest first. Only an identical refusal (same title and
 * reason, no Retry) replaces the older one: two different changes that failed
 * keep a notice and a Retry each, even when their titles read the same.
 */
export function reportWriteFailure(failure: Omit<WriteFailure, 'id'>): string {
  const id = crypto.randomUUID()
  const rest = failure.retry
    ? failures
    : failures.filter((f) => f.retry || f.title !== failure.title || f.reason !== failure.reason)
  emit([{ ...failure, id }, ...rest])
  return id
}

/** Retries every failure that can be retried, oldest first so changes go out in the order they were made. */
export function retryAllWriteFailures(): void {
  const retryable = failures.filter((f) => f.retry)
  if (retryable.length === 0) return
  emit(failures.filter((f) => !f.retry))
  for (const failure of [...retryable].reverse()) failure.retry?.()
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
