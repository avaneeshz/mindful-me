/**
 * Which device-cache entries can be thrown away. Pure: no storage, no clock —
 * the caller passes the stored key names and today's date.
 *
 * Why this exists: browser storage for one site is small (about 5 MB), and the
 * app's caches never shrank. Once it filled, the browser refused to save the
 * sign-in itself, and the person was signed out at the next reload. Routine
 * clean-up keeps the caches bounded; urgent clean-up makes room when a save has
 * just been refused.
 *
 * Only copies are ever selected — never the only copy of anything:
 *  - A past day's "dismissed" list is a today-only picker state, never synced:
 *    nothing reads it after its day.
 *  - Board and checklist days are copies of server rows, so they are dropped
 *    only when there is a server, only past the kept window, and never for a
 *    day that a change still waiting to sync mentions.
 *  - Under pressure, another frame's buttons, categories and notes (re-read
 *    from the server when that frame opens) go too — but only when nothing at
 *    all is waiting to sync, so no unconfirmed edit can be lost.
 * The sign-in, the sync queues, preferences and anything else unrecognised are
 * never selected.
 */

/** Past board/checklist days kept on the device in routine clean-up. */
export const ROUTINE_KEEP_DAYS = 60
/** Past board/checklist days kept when a save has just been refused for lack of space. */
export const URGENT_KEEP_DAYS = 2
/** Days either side of a date mentioned by an unsynced change that are also kept. */
const PROTECT_MARGIN_DAYS = 2

const DISMISSED_PREFIX = 'mindful-me:dismissed:'
const DATED_SERVER_COPY_PREFIXES = ['mindful-me:board:', 'mindful-me:supplements:'] as const
const FRAME_SNAPSHOT_KEYS = ['mindful-me:header-buttons:snapshot', 'mindful-me:header-button-groups:snapshot'] as const
const NOTES_PREFIX = 'mindful-me:notes:'

/**
 * Caches kept in the large device cache (IndexedDB) instead of the small
 * key-value store: every per-day, per-button and per-frame copy. What stays in
 * the small store is small by nature — the sign-in, the queues of unsynced
 * changes, preferences — so the sign-in always has room.
 */
const DEVICE_CACHE_PREFIXES = [
  'mindful-me:board:',
  'mindful-me:supplements:',
  'mindful-me:dismissed:',
  'mindful-me:notes:',
  'mindful-me:display:',
  'mindful-me:header-buttons:snapshot',
  'mindful-me:header-button-groups:snapshot',
] as const

export function isDeviceCacheKey(key: string): boolean {
  return DEVICE_CACHE_PREFIXES.some((prefix) => key.startsWith(prefix))
}

const ISO_DATE = /\d{4}-\d{2}-\d{2}/g
const TRAILING_ISO_DATE = /(\d{4}-\d{2}-\d{2})$/

/**
 * Every copy of the account's data a signed-in device used to keep before the
 * server became the only store. None is read any more while signed in.
 * Outboxes are never selected (like the queues): they hold nothing new, and an
 * empty one costs nothing.
 */
const FORMER_DEVICE_COPY_PREFIXES = [
  'mindful-me:board:',
  'mindful-me:supplements:',
  'mindful-me:notes:',
  'mindful-me:display:',
  'mindful-me:header-buttons:snapshot',
  'mindful-me:header-button-groups:snapshot',
  'mindful-me:state-tiles:',
  'mindful-me:state-tile-notes:',
  'mindful-me:frame-names:',
  'mindful-me:day-offs',
] as const

/**
 * Steps values an older version kept only on this device. `useStepsBackfill`
 * uploads them and removes them itself once the server has every one, so the
 * clean-up never touches them.
 */
function isStepsDeviceValue(key: string): boolean {
  return key.startsWith('mindful-me:display:') && key.endsWith('steps')
}

/**
 * Signed in, with nothing older left waiting to be sent: every former device
 * copy of the account's data, so none stays readable on the device.
 */
export function selectFormerDeviceCopies(keys: readonly string[], input: { serverBacked: boolean; nothingPending: boolean }): string[] {
  if (!input.serverBacked || !input.nothingPending) return []
  return keys.filter(
    (key) =>
      FORMER_DEVICE_COPY_PREFIXES.some((prefix) => key.startsWith(prefix)) && !key.includes(':outbox') && !isStepsDeviceValue(key),
  )
}

export interface RetentionInput {
  keys: readonly string[]
  /** `YYYY-MM-DD`, the device's local today. */
  todayISO: string
  /** True when a save has just been refused for lack of space. */
  urgent: boolean
  /** True when a backend holds the authoritative copy (otherwise local caches are the only copy). */
  serverBacked: boolean
  /** Raw text of every store holding changes not yet confirmed by the server. */
  unsyncedText: readonly string[]
  /** True when nothing at all is waiting to sync. */
  nothingPending: boolean
  /** The frame on screen (1-4); its own caches are always kept. */
  currentFrame: number
}

/** `iso` shifted by `days`, as `YYYY-MM-DD`. */
export function addDaysISO(iso: string, days: number): string {
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10)
}

/** Every date an unsynced change mentions, widened by a small margin either side. */
export function protectedDates(unsyncedText: readonly string[]): Set<string> {
  const dates = new Set<string>()
  for (const text of unsyncedText) {
    for (const match of text.match(ISO_DATE) ?? []) {
      for (let offset = -PROTECT_MARGIN_DAYS; offset <= PROTECT_MARGIN_DAYS; offset += 1) {
        dates.add(addDaysISO(match, offset))
      }
    }
  }
  return dates
}

/** The frame a frame-keyed cache belongs to (`base`, or `base:fN` for frames 2-4), or null when it isn't one. */
function snapshotFrame(key: string): number | null {
  for (const base of FRAME_SNAPSHOT_KEYS) {
    if (key === base) return 1
    const match = key.startsWith(`${base}:f`) ? /^:f([2-4])$/.exec(key.slice(base.length)) : null
    if (match) return Number(match[1])
  }
  return null
}

/** Notes caches are `mindful-me:notes:<button>` in frame 1 and `mindful-me:notes::fN<button>` in frames 2-4. */
function notesFrame(key: string): number | null {
  if (!key.startsWith(NOTES_PREFIX)) return null
  const match = /^:f([2-4])/.exec(key.slice(NOTES_PREFIX.length))
  return match ? Number(match[1]) : 1
}

export function selectDisposableKeys(input: RetentionInput): string[] {
  const keepFrom = addDaysISO(input.todayISO, -(input.urgent ? URGENT_KEEP_DAYS : ROUTINE_KEEP_DAYS))
  // Yesterday's list can still be "today" before the day rolls over in the morning.
  const dismissedKeepFrom = addDaysISO(input.todayISO, -1)
  const guarded = protectedDates(input.unsyncedText)
  const dropOtherFrames = input.urgent && input.serverBacked && input.nothingPending

  const formerCopies = new Set(selectFormerDeviceCopies(input.keys, input))
  return input.keys.filter((key) => {
    if (formerCopies.has(key)) return true
    if (key.startsWith(DISMISSED_PREFIX)) {
      const date = key.slice(DISMISSED_PREFIX.length)
      return TRAILING_ISO_DATE.test(date) && date < dismissedKeepFrom
    }
    if (!input.serverBacked) return false
    if (DATED_SERVER_COPY_PREFIXES.some((prefix) => key.startsWith(prefix))) {
      const date = TRAILING_ISO_DATE.exec(key)?.[1]
      return date !== undefined && date < keepFrom && !guarded.has(date)
    }
    if (!dropOtherFrames) return false
    const frame = snapshotFrame(key) ?? notesFrame(key)
    return frame !== null && frame !== input.currentFrame
  })
}
