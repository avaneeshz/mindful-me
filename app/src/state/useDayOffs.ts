import { useCallback, useEffect, useRef, useState } from 'react'
import { apiClearDayOff, apiListDayOffs, apiSetDayOff } from '@/api/dayOffs'
import { dayOffWindowForMonth, mergeDayOffWindow, normalizeDayOffReason, type DayOff } from '@/domain/dayOffs'
import { deviceTimezone } from '@/lib/localTime'
import { readStoredJSON, writeStoredJSON } from '@/lib/storage'
import { supabaseConfigured } from '@/lib/supabaseClient'
import { fromBoolean, fromNullable, serverWrite } from './serverWrite'

const STORAGE_KEY = 'mindful-me:day-offs'
/** Changes an older version of the app left unsent on this device. Nothing new is ever written here; it is only emptied. */
const OUTBOX_KEY = 'mindful-me:day-offs:outbox'

type OutboxEntry = { op: 'set'; timeZone: string; reason: string | null } | { op: 'clear' }

function loadRecord<T>(key: string): Record<string, T> {
  const stored = readStoredJSON(key)
  return stored && typeof stored === 'object' && !Array.isArray(stored) ? (stored as Record<string, T>) : {}
}

function loadCache(): Record<string, DayOff> {
  return loadRecord<DayOff>(STORAGE_KEY)
}

function setOutbox(localDate: string, entry: OutboxEntry | null): void {
  const outbox = loadRecord<OutboxEntry>(OUTBOX_KEY)
  if (entry) outbox[localDate] = entry
  else delete outbox[localDate]
  writeStoredJSON(OUTBOX_KEY, outbox)
}

/** Replays every queued write; each one that lands leaves the outbox. */
async function flushOutbox(): Promise<void> {
  const outbox = loadRecord<OutboxEntry>(OUTBOX_KEY)
  for (const [localDate, entry] of Object.entries(outbox)) {
    const ok =
      entry.op === 'set'
        ? (await apiSetDayOff(localDate, entry.timeZone, entry.reason)) !== null
        : await apiClearDayOff(localDate)
    if (ok) setOutbox(localDate, null)
  }
}

export interface UseDayOffsResult {
  /** Every marked day loaded so far, keyed `YYYY-MM-DD`. */
  dayOffs: Readonly<Record<string, DayOff>>
  /** Marks `localDate` as a day off, or updates its reason. Sent straight to the server. */
  setDayOff: (localDate: string, reason: string | null) => Promise<void>
  /** Un-marks `localDate`. Server-side it's a soft delete (rule 11). */
  clearDayOff: (localDate: string) => Promise<void>
  /** The day whose write is in flight — its controls disable until it resolves (rule 9). */
  pendingDate: string | null
  error: string | null
}

/**
 * Non-working days, read from `public.day_offs`. `month` is the month the
 * date picker shows; only that 6-week window is fetched (rule 8), re-fetched
 * whenever it changes. A change shows at once and is sent straight away; if
 * the server doesn't confirm it, it is undone and an on-screen notice says
 * so. Nothing is stored on the device while signed in. With no backend
 * configured, the device copy is the no-backend preview's only store.
 *
 * Changes an older version left in this device's outbox are sent once before
 * the first read (see `flushOutbox`), so none is lost in the move.
 */
export function useDayOffs(month: Date): UseDayOffsResult {
  const [dayOffs, setDayOffs] = useState<Record<string, DayOff>>(() => (supabaseConfigured ? {} : loadCache()))
  const dayOffsRef = useRef(dayOffs)
  dayOffsRef.current = dayOffs
  const [pendingDate, setPendingDate] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const { from, to } = dayOffWindowForMonth(month)

  useEffect(() => {
    if (!supabaseConfigured) return
    let cancelled = false
    void flushOutbox()
      .then(() => apiListDayOffs(from, to))
      .then((fresh) => {
        if (cancelled) return
        if (fresh === null) {
          setError('Could not load your days off. Check your connection and try again.')
          return
        }
        setDayOffs((prev) => mergeDayOffWindow(prev, { from, to }, fresh))
      })
    return () => {
      cancelled = true
    }
  }, [from, to])

  /** No-backend preview only: keeps the device copy in step. */
  const commitLocal = useCallback((update: (prev: Record<string, DayOff>) => Record<string, DayOff>) => {
    setDayOffs((prev) => {
      const next = update(prev)
      writeStoredJSON(STORAGE_KEY, next)
      return next
    })
  }, [])

  /** Puts one day back to a given state (`undefined` = not marked). */
  const show = useCallback((localDate: string, value: DayOff | undefined) => {
    setDayOffs((prev) => {
      const next = { ...prev }
      if (value) next[localDate] = value
      else delete next[localDate]
      return next
    })
  }, [])

  const setDayOff = useCallback(
    async (localDate: string, reason: string | null) => {
      const local: DayOff = {
        localDate,
        timeZone: deviceTimezone(),
        reason: normalizeDayOffReason(reason),
        updatedAt: new Date().toISOString(),
      }
      setError(null)
      if (!supabaseConfigured) {
        commitLocal((prev) => ({ ...prev, [localDate]: local }))
        return
      }
      const before = dayOffsRef.current[localDate]
      setPendingDate(localDate)
      await serverWrite<DayOff>({
        failure: `Couldn’t mark ${localDate} as a day off.`,
        label: `Mark ${localDate} as a day off`,
        key: `dayOff:${localDate}`,
        apply: () => show(localDate, local),
        rollback: () => show(localDate, before),
        run: async () => fromNullable(await apiSetDayOff(local.localDate, local.timeZone, local.reason)),
        onSuccess: (saved) => show(localDate, saved),
      })
      setPendingDate(null)
    },
    [commitLocal, show],
  )

  const clearDayOff = useCallback(
    async (localDate: string) => {
      setError(null)
      if (!supabaseConfigured) {
        commitLocal((prev) => {
          const next = { ...prev }
          delete next[localDate]
          return next
        })
        return
      }
      const before = dayOffsRef.current[localDate]
      setPendingDate(localDate)
      await serverWrite({
        failure: `Couldn’t remove the day off on ${localDate}.`,
        label: `Remove the day off on ${localDate}`,
        key: `dayOff:${localDate}`,
        apply: () => show(localDate, undefined),
        rollback: () => show(localDate, before),
        run: async () => fromBoolean(await apiClearDayOff(localDate)),
      })
      setPendingDate(null)
    },
    [commitLocal, show],
  )

  return { dayOffs, setDayOff, clearDayOff, pendingDate, error }
}
