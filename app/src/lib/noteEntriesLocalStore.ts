import type { NoteButtonKey, NoteEntry } from '@/domain/notes'
import { frameKey } from '@/lib/frame'
import { readStoredText, writeStoredJSON } from '@/lib/storage'

const STORAGE_PREFIX = 'mindful-me:notes:'

function keyFor(buttonKey: NoteButtonKey): string {
  return `${frameKey(STORAGE_PREFIX)}${buttonKey}`
}

/**
 * Rule 6 — every write lands locally first, instantly, regardless of
 * connectivity — mirrors `state/localPersistence.ts` exactly, just keyed by
 * button rather than by calendar day (a note-entry log has no "day" of its
 * own the way the board does). Plaintext in `localStorage`, same as every
 * other locally-cached sensitive field this app already has
 * (`ScheduledActivity.flags`/`quality`/`symptoms`/`notes` all round-trip
 * through `localPersistence.ts` unencrypted too) — rule 10's encryption
 * applies to the DB at rest, not to this device-only, local-first fallback.
 *
 * Both functions fail closed (never throw): a private-browsing tab, a full
 * quota, or storage blocked by policy degrades to "this session's in-memory
 * state only" rather than crashing the app.
 */
export function loadLocalNoteEntries(buttonKey: NoteButtonKey): NoteEntry[] | null {
  try {
    const raw = readStoredText(keyFor(buttonKey))
    if (!raw) return null
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return null
    // `giftType` was renamed to the generic `entryType` when Prayer and
    // Learnings gained their own type lists, then became the `entryTypes`
    // array once several types could be picked — carry older local rows over.
    // `updatedAt` is newer still (edit/delete support) — a row cached before
    // that shipped has no edit history yet, so `createdAt` is the correct
    // fallback (equal timestamps read as "never edited" — see
    // `noteEntryWasEdited`).
    return parsed.map((row: Record<string, unknown>) => {
      const { entryType, giftType, ...rest } = row
      const single = (entryType ?? giftType ?? null) as string | null
      return {
        ...rest,
        entryTypes: Array.isArray(row.entryTypes) ? row.entryTypes : single ? [single] : [],
        updatedAt: row.updatedAt ?? row.createdAt,
      }
    }) as unknown as NoteEntry[]
  } catch {
    return null
  }
}

export function saveLocalNoteEntries(buttonKey: NoteButtonKey, entries: readonly NoteEntry[]): void {
  try {
    writeStoredJSON(keyFor(buttonKey), entries)
  } catch {
    // In-memory state is still correct; only cross-reload durability is lost.
  }
}
