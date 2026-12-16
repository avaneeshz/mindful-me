import type { HeaderButtonConfig, HeaderButtonGroup } from '@/domain/headerButtons'
import { frameKey } from '@/lib/frame'
import { readStoredJSON, tryWriteStoredJSON } from '@/lib/storage'
import { reportStoreWrite } from '@/lib/storageHealth'

const SNAPSHOT_KEY = 'mindful-me:header-buttons:snapshot'
const GROUPS_KEY = 'mindful-me:header-button-groups:snapshot'

/**
 * Rule 6 — every write lands locally first, instantly, regardless of
 * connectivity. A single full snapshot of this user's effective button
 * list (every button they have — from their own initial provisioning or
 * added since — with their own hide/reorder state already applied) — the
 * same "one authoritative local
 * copy, server wins once it answers" shape `useNoteEntries`/`useDailyValue`
 * already use, rather than three separately-reconciled pieces. Absent
 * entirely (nothing ever saved here — first run on this device, or no
 * backend ever configured) falls back to `DEFAULT_HEADER_BUTTONS`
 * unmodified, which is itself indistinguishable from "server confirmed
 * exactly the defaults, unmodified" — both render identically.
 *
 * Fails closed (never throws): a private-browsing tab, a full quota, or
 * storage blocked by policy degrades to "this session's in-memory state
 * only" rather than crashing the app, same contract every other local store
 * in this project already follows.
 */
export function loadLocalHeaderButtons(): HeaderButtonConfig[] | null {
  const parsed = readStoredJSON(frameKey(SNAPSHOT_KEY))
  return Array.isArray(parsed) ? (parsed as HeaderButtonConfig[]) : null
}

export function saveLocalHeaderButtons(buttons: readonly HeaderButtonConfig[]): void {
  // In-memory state is still correct if this fails; the app says the device is full.
  reportStoreWrite('header-buttons', tryWriteStoredJSON(frameKey(SNAPSHOT_KEY), buttons))
}

/** The user's categories — same one-local-copy, fail-closed contract as the button snapshot above. */
export function loadLocalHeaderButtonGroups(): HeaderButtonGroup[] | null {
  const parsed = readStoredJSON(frameKey(GROUPS_KEY))
  return Array.isArray(parsed) && parsed.length > 0 ? (parsed as HeaderButtonGroup[]) : null
}

export function saveLocalHeaderButtonGroups(groups: readonly HeaderButtonGroup[]): void {
  reportStoreWrite('header-button-groups', tryWriteStoredJSON(frameKey(GROUPS_KEY), groups))
}
