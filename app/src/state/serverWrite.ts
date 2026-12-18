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
 * be built on a change the server doesn't have.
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
}

export type ServerWriteResult<R> = { ok: true; result: R } | { ok: false; refused: boolean; message: string }

export const CONNECTION_REASON = 'Nothing was saved. Check your connection and try again.'
export const OFFLINE_REASON = 'You’re offline, so nothing was saved. Try again once you’re connected.'
const BLOCKED_REASON = 'An earlier change to this item didn’t save, so this one wasn’t sent.'

interface Chain {
  tail: Promise<unknown>
  /** Incremented every time a write on this key fails; a queued write compares it to see if it must be skipped. */
  failures: number
}
const chains = new Map<string, Chain>()

/** Sends one change. Resolves once the server has answered (or the request failed). */
export async function serverWrite<R>(spec: ServerWriteSpec<R>): Promise<ServerWriteResult<R>> {
  spec.apply?.()

  const attempt = async (): Promise<WriteOutcome<R>> => {
    try {
      return await spec.run()
    } catch {
      return { ok: false }
    }
  }

  let outcome: WriteOutcome<R> | 'blocked'
  if (spec.key) {
    const chain = chains.get(spec.key) ?? { tail: Promise.resolve(), failures: 0 }
    chains.set(spec.key, chain)
    const failuresBefore = chain.failures
    const mine = chain.tail.then(async () => {
      if (chain.failures !== failuresBefore) return 'blocked' as const
      const result = await attempt()
      if (!result.ok) chain.failures += 1
      return result
    })
    chain.tail = mine.catch(() => undefined)
    outcome = await mine
    if (chains.get(spec.key)?.tail === chain.tail) chains.delete(spec.key)
  } else {
    outcome = await attempt()
  }

  if (outcome !== 'blocked' && outcome.ok) {
    logActivity({ kind: 'save', summary: `Saved: ${spec.label}` })
    spec.onSuccess?.(outcome.result)
    return { ok: true, result: outcome.result }
  }

  const refused = outcome !== 'blocked' && Boolean(outcome.reason)
  const reason =
    outcome === 'blocked' ? BLOCKED_REASON : outcome.reason ? outcome.reason : isOnline() ? CONNECTION_REASON : OFFLINE_REASON
  spec.rollback?.()
  spec.onFailure?.(reason)
  logActivity({ kind: 'save', level: 'error', summary: `Not saved: ${spec.label}`, detail: { reason } })
  reportWriteFailure({
    title: spec.failure,
    reason,
    // A refusal won't change on a second try; anything else might.
    retry: refused ? undefined : () => void serverWrite(spec),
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
