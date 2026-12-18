import type { DisplayButtonKey } from '@/domain/displayButtons'
import { frameKey } from '@/lib/frame'
import { readStoredText, removeStored, writeStoredJSON } from '@/lib/storage'

const STORAGE_PREFIX = 'mindful-me:display:'

function keyFor(buttonKey: DisplayButtonKey, frame?: number): string {
  return `${frameKey(STORAGE_PREFIX, frame)}${buttonKey}`
}

type DayMap = Record<string, number>

function readMap(buttonKey: DisplayButtonKey, frame?: number): DayMap {
  try {
    const raw = readStoredText(keyFor(buttonKey, frame))
    if (!raw) return {}
    const parsed: unknown = JSON.parse(raw)
    return parsed && typeof parsed === 'object' ? (parsed as DayMap) : {}
  } catch {
    return {}
  }
}

/**
 * Per-day set/replace storage for a display button — one key per button
 * holding a `{ 'YYYY-MM-DD': number }` map. Local-only (no backend), fail-
 * closed like every other local store in this app.
 */
export function loadDisplayValue(buttonKey: DisplayButtonKey, date: string, frame?: number): number | null {
  const value = readMap(buttonKey, frame)[date]
  return typeof value === 'number' ? value : null
}

export function saveDisplayValue(buttonKey: DisplayButtonKey, date: string, value: number | null): void {
  try {
    const map = readMap(buttonKey)
    if (value === null) {
      delete map[date]
    } else {
      map[date] = value
    }
    writeStoredJSON(keyFor(buttonKey), map)
  } catch {
    // In-memory state is still correct; only cross-reload durability is lost.
  }
}

/** One past day's stored value, for the history list. */
export interface DisplayValueHistoryEntry {
  date: string
  value: number
}

/**
 * Pure: turns a raw `{ 'YYYY-MM-DD': number }` day-map into a history list,
 * most recent day first. Split out from `listLocalDisplayValues` below so it
 * can be tested without a `window.localStorage` to read from — the same
 * "pure logic separated from its I/O wrapper" shape
 * `state/dismissedActivities.ts`'s own `toggleDismissedName` already
 * establishes. ISO date strings sort correctly as plain strings, so no date
 * parsing is needed here.
 */
export function sortDisplayValueHistory(map: Readonly<DayMap>): DisplayValueHistoryEntry[] {
  return Object.entries(map)
    .map(([date, value]) => ({ date, value }))
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))
}

/**
 * Every day this button has ever had a value for on THIS device, most
 * recent first — the local day-map's own history, nothing extra tracked.
 * For a `synced: true` button (Steps, Protein — see
 * `state/useDisplayValueHistory.ts`) this is the local-first cache the
 * server reconciles into; for a non-synced button (none today, but the
 * store stays generic) it would be the only history that exists at all.
 * Unbounded on purpose, like every other "one row per calendar day" history
 * in this app (`list_daily_values`'s own reasoning) — a device's own
 * day-value log doesn't grow the way a user's full activity history would.
 */
export function listLocalDisplayValues(buttonKey: DisplayButtonKey): DisplayValueHistoryEntry[] {
  return sortDisplayValueHistory(readMap(buttonKey))
}

/**
 * Which of this device's local day-values for a button aren't in the given
 * set of server dates yet — the pure diff behind
 * `state/useStepsBackfill.ts`'s one-time upload of pre-migration local-only
 * Steps data. Split out the same way `sortDisplayValueHistory` above is (no
 * I/O), so every edge case — nothing local, nothing missing, a genuine mix —
 * is directly testable without a `window.localStorage` or a network call.
 */
export function localOnlyDisplayValues(
  localEntries: readonly DisplayValueHistoryEntry[],
  serverDates: ReadonlySet<string>,
): DisplayValueHistoryEntry[] {
  return localEntries.filter((entry) => !serverDates.has(entry.date))
}

/** Removes this frame's device copy of one button's values — once the server is known to hold every one. */
export function clearLocalDisplayValues(buttonKey: DisplayButtonKey): void {
  removeStored(keyFor(buttonKey))
}
