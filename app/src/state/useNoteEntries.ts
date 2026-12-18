import { useCallback, useEffect, useRef, useState } from 'react'
import { apiCreateNoteEntry, apiDeleteNoteEntry, apiListNoteEntries, apiUpdateNoteEntry } from '@/api/notes'
import { generateId } from '@/domain/scheduling'
import { noteButtonLabel, sortNotesNewestFirst, type NoteButtonKey, type NoteEntry } from '@/domain/notes'
import { supabaseConfigured } from '@/lib/supabaseClient'
import { fromBoolean, fromNullable, serverWrite } from './serverWrite'

export type NoteHistoryStatus = 'idle' | 'loading' | 'ready' | 'error'

export interface UseNoteEntriesResult {
  entries: NoteEntry[]
  /** History-fetch state — distinct from `submitting`, which only covers Store. */
  status: NoteHistoryStatus
  /** Set when the history couldn't be loaded. A failed save is shown as an on-screen notice instead. */
  error: string | null
  /** True from the moment Store is pressed until the server answers — the Add-button double-submit guard (rule 9's spirit, applied to Store). */
  submitting: boolean
  /** `when` is the moment the note happened; omit it for "now", stamped by the server's own clock. */
  addNote: (note: string, entryTypes: readonly string[], when?: Date) => Promise<boolean>
  /** The id of the entry currently being saved (edit) or removed, if any — the same double-submit guard as `submitting`, scoped per-row since a history list has many independent rows. */
  pendingEntryId: string | null
  updateNote: (id: string, note: string, entryTypes: readonly string[]) => Promise<boolean>
  deleteNote: (id: string) => Promise<boolean>
}

/**
 * One button's note log, read from the server. Add, edit and delete wait for
 * the server's answer (the button shows it is saving): the list changes only
 * once the server confirms, and on failure an on-screen notice names what
 * failed and the result is `false`, so the form keeps what was typed. Nothing
 * is stored on the device.
 *
 * `active` gates the network fetch so a popover that has never been opened
 * never issues a request — each `NoteButtonPill` passes its own `open`
 * state through.
 */
export function useNoteEntries(buttonKey: NoteButtonKey, active: boolean): UseNoteEntriesResult {
  const [entries, setEntries] = useState<NoteEntry[]>([])
  const [status, setStatus] = useState<NoteHistoryStatus>('idle')
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [pendingEntryId, setPendingEntryId] = useState<string | null>(null)
  const hasFetchedRef = useRef(false)

  useEffect(() => {
    if (!active || hasFetchedRef.current) return
    if (!supabaseConfigured) {
      setStatus('ready')
      return
    }
    hasFetchedRef.current = true
    let cancelled = false
    setStatus('loading')
    apiListNoteEntries(buttonKey).then((server) => {
      if (cancelled) return
      if (server === null) {
        setStatus('error')
        setError('Could not load your saved notes. Check your connection and try again.')
        return
      }
      setEntries(sortNotesNewestFirst(server))
      setStatus('ready')
    })
    return () => {
      cancelled = true
    }
  }, [active, buttonKey])

  const describe = (entryTypes: readonly string[]) =>
    `“${noteButtonLabel(buttonKey)}”${entryTypes.length ? ` · ${entryTypes.join(', ')}` : ''}`

  const addNote = useCallback(
    async (note: string, entryTypes: readonly string[], when?: Date): Promise<boolean> => {
      const trimmed = note.trim()
      if (trimmed === '') return false
      if (submitting) return false
      setError(null)

      const id = generateId()
      const now = (when ?? new Date()).toISOString()
      if (!supabaseConfigured) {
        setEntries((prev) => sortNotesNewestFirst([{ id, buttonKey, note: trimmed, entryTypes, createdAt: now, updatedAt: now }, ...prev]))
        return true
      }

      setSubmitting(true)
      const out = await serverWrite<NoteEntry>({
        failure: `Couldn’t save your note on ${describe(entryTypes)}.`,
        label: `Add note on ${describe(entryTypes)}`,
        key: `note:${id}`,
        // `id` is sent, so a Retry after a lost answer can't make a second copy.
        run: async () => fromNullable(await apiCreateNoteEntry(buttonKey, trimmed, [...entryTypes], id, when ? now : null)),
        onSuccess: (saved) => setEntries((prev) => sortNotesNewestFirst([saved, ...prev.filter((e) => e.id !== saved.id)])),
      })
      setSubmitting(false)
      return out.ok
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [buttonKey, submitting],
  )

  const updateNote = useCallback(
    async (id: string, note: string, entryTypes: readonly string[]): Promise<boolean> => {
      const trimmed = note.trim()
      if (trimmed === '') return false
      if (pendingEntryId !== null) return false // Rule 9's guard, per-row.
      setError(null)

      if (!supabaseConfigured) {
        const now = new Date().toISOString()
        setEntries((prev) => prev.map((e) => (e.id === id ? { ...e, note: trimmed, entryTypes, updatedAt: now } : e)))
        return true
      }

      setPendingEntryId(id)
      const out = await serverWrite<NoteEntry>({
        failure: `Couldn’t save your edit to the note on ${describe(entryTypes)}.`,
        label: `Edit note on ${describe(entryTypes)}`,
        key: `note:${id}`,
        run: async () => fromNullable(await apiUpdateNoteEntry(id, trimmed, [...entryTypes])),
        onSuccess: (saved) => setEntries((prev) => prev.map((e) => (e.id === id ? saved : e))),
      })
      setPendingEntryId(null)
      return out.ok
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [buttonKey, pendingEntryId],
  )

  const deleteNote = useCallback(
    async (id: string): Promise<boolean> => {
      if (pendingEntryId !== null) return false // Rule 9's guard, per-row.
      setError(null)

      if (!supabaseConfigured) {
        setEntries((prev) => prev.filter((e) => e.id !== id))
        return true
      }

      // Rule 11 — the server side is a real soft delete (recoverable for 30 days, then purged).
      const removed = entries.find((entry) => entry.id === id)
      setPendingEntryId(id)
      const out = await serverWrite({
        failure: `Couldn’t delete the note on “${noteButtonLabel(buttonKey)}”.`,
        label: `Delete note on “${noteButtonLabel(buttonKey)}”${removed ? `: ${removed.note}` : ''}`,
        key: `note:${id}`,
        run: async () => fromBoolean(await apiDeleteNoteEntry(id)),
        onSuccess: () => setEntries((prev) => prev.filter((e) => e.id !== id)),
      })
      setPendingEntryId(null)
      return out.ok
    },
    [buttonKey, entries, pendingEntryId],
  )

  return { entries, status, error, submitting, addNote, pendingEntryId, updateNote, deleteNote }
}
