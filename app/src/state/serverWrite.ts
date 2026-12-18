import { warnBeforeLeaving } from '@/lib/appVisibility'
import { isWriteRejection } from '@/api/headerButtons'
import { logActivity } from '@/lib/activityLogger'
import { isOnline } from '@/lib/connectivity'
import { reportWriteFailure } from './writeFailures'

/**
 * Every user change goes through here: it is sent to the server once, and
 * only the server's answer decides whether it stays on screen.
 *
 * 1. `apply` updates the screen straight away, so a tap never feels ignored.
 * 2. `run` sends the change. Nothing is stored on the device, and nothing is
 *    retried in the background.
 * 3. Success: `onSuccess` receives the server's result.
 *    Failure: `rollback` puts the screen back as it was, and a notice names
 *    the operation and says why. Its Retry button runs the whole change again.
 *
 * Writes to the same record (`key`) are sent one after another, in the order
 * they were made, so a rename can't overtake the create it depends on. When an
 * earlier write to that record fails, the later ones are not sent: they would
 * be built on a change the server doesn't have. Their screen changes are
 * undone newest first, then the failed one's, so the screen ends exactly
 * where it was before the first of them.
 */
export type WriteOutcome<R> =
  | { ok: true; result: R }
  /** `reason` is the server's own sentence for a refusal (a duplicate name, an overlap). Absent means "didn't get through". */
  | { ok: false; reason?: string }

export interface ServerWriteSpec<R> {
  /** What failed, as a full sentence: `Couldn't rename tile “Work”.` */
  failure: string
  /** Plain words for the activity log: `Rename tile “Work”`. */
  label: string
  /** Writes sharing a key are sent strictly in order. Usually `entity:id`. */
  key?: string
  run: () => Promise<WriteOutcome<R>>
  apply?: () => void
  rollback?: () => void
  onSuccess?: (result: R) => void
  /** Called after `rollback` on failure, e.g. to put an error into a form. */
  onFailure?: (message: string) => void
  /** The screen already shows the change (the timeline's reducer applied it): skip `apply` on the first send, use it only on Retry. */
  alreadyApplied?: boolean
}

export type ServerWriteResult<R> = { ok: true; result: R } | { ok: false; refused: boolean; message: string }

export const CONNECTION_REASON = 'Nothing was saved. Check your connection and try again.'
export const OFFLINE_REASON = 'You’re offline, so nothing was saved. Try again once you’re connected.'
const BLOCKED_REASON = 'An earlier change to this item didn’t save, so this one wasn’t sent.'

interface Queued {
  spec: ServerWriteSpec<unknown>
  /** An earlier write to the same record failed: this one is not sent, and its screen change was already undone. */
  blocked: boolean
  settle: (outcome: WriteOutcome<unknown> | 'blocked') => void
}
const queues = new Map<string, Queued[]>()

async function attempt<R>(spec: ServerWriteSpec<R>): Promise<WriteOutcome<R>> {
  try {
    return await spec.run()
  } catch {
    return { ok: false }
  }
}

/** Sends one record's writes strictly one after another. */
async function drainQueue(key: string, queue: Queued[]): Promise<void> {
  while (queue.length > 0) {
    const head = queue[0]
    if (head.blocked) {
      queue.shift()
      head.settle('blocked')
      continue
    }
    const outcome = await attempt(head.spec)
    if (!outcome.ok) {
      // Undo every later change to this record, newest first, before the failed one undoes its own.
      for (let i = queue.length - 1; i >= 1; i -= 1) {
        if (queue[i].blocked) continue
        queue[i].blocked = true
        queue[i].spec.rollback?.()
      }
    }
    queue.shift()
    head.settle(outcome)
  }
  queues.delete(key)
}

function sendInOrder(key: string, spec: ServerWriteSpec<unknown>): Promise<WriteOutcome<unknown> | 'blocked'> {
  return new Promise((settle) => {
    const existing = queues.get(key)
    const queue = existing ?? []
    queue.push({ spec, blocked: false, settle })
    if (!existing) {
      queues.set(key, queue)
      void drainQueue(key, queue)
    }
  })
}

/** How many changes are on their way to the server right now — the header's "Saving…" state. */
let savesInFlight = 0
const inFlightListeners = new Set<() => void>()
function setSavesInFlight(next: number): void {
  savesInFlight = next
  for (const listener of inFlightListeners) listener()
}
export function getSavesInFlight(): number {
  return savesInFlight
}
// Closing or reloading the tab mid-save would cut the request off with no notice: ask first.
warnBeforeLeaving(() => savesInFlight > 0)

export function subscribeSavesInFlight(listener: () => void): () => void {
  inFlightListeners.add(listener)
  return () => {
    inFlightListeners.delete(listener)
  }
}

/** Sends one change. Resolves once the server has answered (or the request failed). */
export async function serverWrite<R>(spec: ServerWriteSpec<R>): Promise<ServerWriteResult<R>> {
  if (!spec.alreadyApplied) spec.apply?.()

  setSavesInFlight(savesInFlight + 1)
  let outcome: WriteOutcome<R> | 'blocked'
  try {
    outcome = (spec.key ? await sendInOrder(spec.key, spec as ServerWriteSpec<unknown>) : await attempt(spec)) as
      | WriteOutcome<R>
      | 'blocked'
  } finally {
    setSavesInFlight(savesInFlight - 1)
  }

  if (outcome !== 'blocked' && outcome.ok) {
    logActivity({ kind: 'save', summary: `Saved: ${spec.label}` })
    spec.onSuccess?.(outcome.result)
    return { ok: true, result: outcome.result }
  }

  const refused = outcome !== 'blocked' && Boolean(outcome.reason)
  const reason =
    outcome === 'blocked' ? BLOCKED_REASON : outcome.reason ? outcome.reason : isOnline() ? CONNECTION_REASON : OFFLINE_REASON
  // A blocked write's screen change was already undone, in the right order, when the earlier one failed.
  if (outcome !== 'blocked') spec.rollback?.()
  spec.onFailure?.(reason)
  logActivity({ kind: 'save', level: 'error', summary: `Not saved: ${spec.label}`, detail: { reason } })
  reportWriteFailure({
    title: spec.failure,
    reason,
    // A refusal won't change on a second try; anything else might.
    retry: refused ? undefined : () => void serverWrite({ ...spec, alreadyApplied: false }),
  })
  return { ok: false, refused, message: reason }
}

/** For APIs that answer `true`/`false`. */
export const fromBoolean = (ok: boolean): WriteOutcome<boolean> => (ok ? { ok: true, result: true } : { ok: false })

/** For APIs that answer the saved value or `null`. */
export function fromNullable<R>(value: R | null): WriteOutcome<R> {
  return value === null ? { ok: false } : { ok: true, result: value }
}

/** For APIs that answer `{ ok, reason }`: a known `reason` is turned into the sentence the user sees. */
export function fromReasoned<R extends { ok: boolean; reason?: string }>(
  value: R,
  sentenceFor: (reason: string) => string | undefined,
): WriteOutcome<R> {
  if (value.ok) return { ok: true, result: value }
  return { ok: false, reason: value.reason ? sentenceFor(value.reason) : undefined }
}

/**
 * For APIs that answer the saved value, `false`/`null` when the request didn't
 * get through, or a refusal carrying the server's own sentence (a clashing name).
 */
export function fromRejectable(result: unknown): WriteOutcome<unknown> {
  if (isWriteRejection(result)) return { ok: false, reason: result.rejected }
  return result === null || result === false ? { ok: false } : { ok: true, result }
}
