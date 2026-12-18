import type { ScheduledActivity } from '@/domain/types'
import type { BoardAction, BoardState } from './boardReducer'
import { apiCreateScheduledActivity, apiRescheduleScheduledActivity } from '@/api/scheduledActivities'
import { runIntent, saveFieldValues, type SyncIntent } from './sync'
import { reportWriteFailure } from './writeFailures'
import { serverWrite, type WriteOutcome } from './serverWrite'

/**
 * Timeline changes go straight to the server. The reducer has already put
 * the change on screen; each server write this implies is sent once, and if
 * the server doesn't confirm it, the activity is put back to the version it
 * had before (via `setActivityVersion`) and a notice names what failed.
 * Nothing is stored on the device and nothing is retried in the background.
 *
 * Writes to one activity are sent strictly in order (`serverWrite`'s `key`).
 */

/** Server error codes a retry can never change: the server refused the change outright. */
const REFUSED_CODES = new Set([
  'P0001', // a rule the server enforces (e.g. `schedule_conflict`)
  '22P02', // invalid input syntax (e.g. a value that is not a UUID)
  '22023', // invalid parameter value
  '22003', // numeric value out of range
  '22001', // value too long
  '23502', // not-null violation
  '23503', // foreign-key violation
  '23505', // unique violation
  '23514', // check violation
  '23P01', // exclusion violation (an overlap, at the database level)
  '42501', // insufficient privilege
  'PGRST202', // the function does not exist on this server
  'PGRST204', // a column does not exist on this server
])

function fieldOf(error: unknown, field: 'code' | 'message'): string | undefined {
  if (typeof error === 'object' && error !== null && field in error) {
    const value = (error as Record<string, unknown>)[field]
    return typeof value === 'string' ? value : undefined
  }
  return undefined
}

/**
 * The sentence for a refusal, or `undefined` when the request simply didn't
 * get through (an unreachable server, a timeout, an expired login), which a
 * retry might fix.
 */
export function refusalReason(error: unknown): string | undefined {
  const code = fieldOf(error, 'code')
  if (code === undefined || !REFUSED_CODES.has(code)) return undefined
  const message = fieldOf(error, 'message') ?? ''
  if (code === '23P01' || message.includes('schedule_conflict')) {
    return 'It overlaps another activity saved to your account. Reload to see the latest timeline.'
  }
  if (message.includes('not_found') || code === '23503') return 'It no longer exists on your account. Reload to see the latest timeline.'
  if (code === 'PGRST202' || code === 'PGRST204') return 'The server is being updated. Reload the app and try again.'
  return 'The server refused this change, so nothing was saved.'
}

/** Sends an activity's field values again; a failure shows its own notice, with Retry. */
function retryFieldValues(activity: ScheduledActivity): Promise<unknown> {
  const name = activity.name ?? 'this activity'
  return serverWrite({
    failure: `Couldn’t save the field values of “${name}”.`,
    label: `Save the field values of “${name}”`,
    key: `scheduledActivity:${activity.id}`,
    run: async () => {
      try {
        await saveFieldValues(activity, true)
        return { ok: true, result: undefined }
      } catch (error) {
        return { ok: false, reason: refusalReason(error) }
      }
    },
  })
}

async function send(intent: SyncIntent, reference: Date): Promise<WriteOutcome<undefined>> {
  try {
    if (intent.kind === 'create' || intent.kind === 'reschedule') {
      // The activity itself first. Once that is saved it stays on screen, even if its field values then fail.
      if (intent.kind === 'create') await apiCreateScheduledActivity(intent.activity, reference)
      else await apiRescheduleScheduledActivity(intent.activity, reference)
      try {
        await saveFieldValues(intent.activity, intent.kind === 'reschedule')
      } catch {
        const activity = intent.activity
        reportWriteFailure({
          title: `“${activity.name ?? 'This activity'}” was saved, but its field values weren’t.`,
          reason: 'Check your connection and try again.',
          retry: () => void retryFieldValues(activity),
        })
      }
      return { ok: true, result: undefined }
    }
    await runIntent(intent, reference)
    return { ok: true, result: undefined }
  } catch (error) {
    return { ok: false, reason: refusalReason(error) }
  }
}

/** The activity a write is about. */
export function intentActivityId(intent: SyncIntent): string {
  switch (intent.kind) {
    case 'create':
    case 'reschedule':
    case 'flags':
    case 'status':
      return intent.activity.id
    case 'delete':
    case 'restore':
      return intent.id
    case 'addReflection':
    case 'removeReflection':
      return intent.scheduledActivityId
  }
}

/** One sentence naming exactly what didn't save, and the matching activity-log line. */
export function describeBoardWrite(intent: SyncIntent, name: string): { failure: string; label: string } {
  switch (intent.kind) {
    case 'create':
      return { failure: `Couldn’t log “${name}”.`, label: `Log “${name}”` }
    case 'reschedule':
      return { failure: `Couldn’t save your changes to “${name}”.`, label: `Edit “${name}”` }
    case 'flags':
      return { failure: `Couldn’t change the flag on “${name}”.`, label: `Change the flag on “${name}”` }
    case 'status': {
      const done = intent.activity.status === 'completed'
      return {
        failure: `Couldn’t mark “${name}” as ${done ? 'done' : 'not done'}.`,
        label: `Mark “${name}” as ${done ? 'done' : 'not done'}`,
      }
    }
    case 'delete':
      return { failure: `Couldn’t delete “${name}”.`, label: `Delete “${name}”` }
    case 'restore':
      return { failure: `Couldn’t undo deleting “${name}”.`, label: `Undo deleting “${name}”` }
    case 'addReflection':
      return { failure: `Couldn’t attach a state tile to “${name}”.`, label: `Attach state tile ${intent.card} to “${name}”` }
    case 'removeReflection':
      return { failure: `Couldn’t remove a state tile from “${name}”.`, label: `Remove state tile ${intent.card} from “${name}”` }
  }
}

/**
 * Sends the writes one reducer step implies. `before`/`after` are the
 * activity's versions either side of the step (`null` = not on the board),
 * so a failure can put the screen back and Retry can show the change again.
 * `reference` is the calendar day the activity's minutes are counted from.
 */
export function sendBoardWrites(
  intents: readonly SyncIntent[],
  prev: BoardState,
  next: BoardState,
  reference: Date,
  dispatch: (action: BoardAction) => void,
): void {
  for (const intent of intents) {
    const id = intentActivityId(intent)
    const before = prev.activities.find((a) => a.id === id) ?? null
    const after = next.activities.find((a) => a.id === id) ?? null
    sendBoardWrite(intent, before, after, reference, dispatch)
  }
}

/**
 * Activities with a write the server hasn't answered yet, so a timeline
 * reload can't take an unconfirmed change off the screen before its answer
 * arrives. Memory only: a page reload starts empty.
 */
const inFlight = new Map<string, { saves: number; deletes: number }>()

export function inFlightActivityIds(): { save: Set<string>; delete: Set<string> } {
  const save = new Set<string>()
  const del = new Set<string>()
  for (const [id, count] of inFlight) {
    if (count.saves > 0) save.add(id)
    if (count.deletes > 0) del.add(id)
  }
  return { save, delete: del }
}

function track(id: string, isDelete: boolean, done: Promise<unknown>): void {
  const count = inFlight.get(id) ?? { saves: 0, deletes: 0 }
  if (isDelete) count.deletes += 1
  else count.saves += 1
  inFlight.set(id, count)
  void done.finally(() => {
    if (isDelete) count.deletes -= 1
    else count.saves -= 1
    if (count.saves <= 0 && count.deletes <= 0) inFlight.delete(id)
  })
}

/**
 * Sends one timeline write. `apply`/`rollback` show the change again (Retry)
 * or take it off (failure); leave them out when the activity isn't on screen.
 * `reference` is the calendar day the activity's minutes are counted from.
 */
export function sendActivityWrite(
  intent: SyncIntent,
  reference: Date,
  screen: { name: string; apply?: () => void; rollback?: () => void },
): Promise<unknown> {
  const id = intentActivityId(intent)
  const done = serverWrite({
    ...describeBoardWrite(intent, screen.name),
    key: `scheduledActivity:${id}`,
    alreadyApplied: true,
    apply: screen.apply,
    rollback: screen.rollback,
    run: () => send(intent, reference),
  })
  track(id, intent.kind === 'delete', done)
  return done
}

/** Classic's board: one write, undone by putting the activity back to `before` in the reducer. `before`/`after` both `null` = not on screen. */
export function sendBoardWrite(
  intent: SyncIntent,
  before: ScheduledActivity | null,
  after: ScheduledActivity | null,
  reference: Date,
  dispatch: (action: BoardAction) => void,
): Promise<unknown> {
  const id = intentActivityId(intent)
  const name = (after ?? before)?.name ?? ('activity' in intent ? intent.activity.name : null) ?? 'this activity'
  const onScreen = before !== null || after !== null
  return sendActivityWrite(intent, reference, {
    name,
    apply: onScreen ? () => dispatch({ type: 'setActivityVersion', id, activity: after }) : undefined,
    rollback: onScreen ? () => dispatch({ type: 'setActivityVersion', id, activity: before }) : undefined,
  })
}
