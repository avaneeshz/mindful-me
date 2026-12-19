import { useCallback, useEffect, useRef, useState } from 'react'
import { apiListSupplementCompletions, apiSetSupplementCompletion } from '@/api/supplements'
import {
  fullDayChecklist,
  mergeServerDay,
  putDayCompletion,
  type ChecklistDays,
  type SupplementCompletion, type SupplementItemConfig,
  type SupplementItemKey,
} from '@/domain/supplements'
import { supabaseConfigured } from '@/lib/supabaseClient'
import { fromNullable, serverWrite } from './serverWrite'

export type SupplementsStatus = 'idle' | 'loading' | 'ready' | 'error'

export interface UseSupplementCompletionsResult {
  /** The full checklist for `localDate`, in this button's own configured item order — untouched items render unchecked. */
  checklist: SupplementCompletion[]
  /** How many of `checklist` are ticked — what the button's face shows. */
  doneCount: number
  /** False until this day's state has been read at least once, so the face never shows a made-up `0/N`. */
  loaded: boolean
  status: SupplementsStatus
  error: string | null
  setCompletion: (itemKey: SupplementItemKey, done: boolean, note: string) => Promise<void>
}

type DayKey = string

/**
 * One calendar day's checklist for ONE checklist-category header button
 * (`headerButtonId`/`items` come from that button's own `HeaderButtonConfig`),
 * read from the server. A tick shows at once and is sent straight away; if
 * the server doesn't confirm it, it is undone and an on-screen notice says so.
 * Nothing is stored on the device.
 *
 * The day is read as soon as the button is on screen — not only once its
 * popover opens — because the button's face shows the day's `done/total`
 * count. It is read again each time the popover opens, so a change made on
 * another device shows up.
 *
 * Each day's entries are kept under their own key, so a tick whose server
 * answer arrives after the user has moved to another day lands on the day it
 * was made for, never on the day now on screen. A read that was already on
 * its way when an item was ticked never overwrites that tick.
 */
export function useSupplementCompletions(
  headerButtonId: string,
  items: readonly SupplementItemConfig[],
  localDate: string,
  active: boolean,
): UseSupplementCompletionsResult {
  const dayKey: DayKey = `${headerButtonId}:${localDate}`
  const [byDay, setByDay] = useState<ChecklistDays>({})
  const byDayRef = useRef(byDay)
  byDayRef.current = byDay
  const [loadedDays, setLoadedDays] = useState<ReadonlySet<DayKey>>(() => new Set())
  const [status, setStatus] = useState<SupplementsStatus>('idle')
  const [error, setError] = useState<string | null>(null)
  /** Items ticked while a read of that day was on its way — the read's answer must not overwrite them. */
  const touchedDuringRead = useRef(new Map<DayKey, Set<SupplementItemKey>>())
  /** Bumped each time the popover opens, so opening reads the day again (closing doesn't). */
  const [opens, setOpens] = useState(0)

  useEffect(() => {
    if (active) setOpens((n) => n + 1)
  }, [active])

  useEffect(() => {
    setError(null)
  }, [dayKey])

  useEffect(() => {
    if (!supabaseConfigured) {
      setStatus('ready')
      return
    }
    let cancelled = false
    const touched = new Set<SupplementItemKey>()
    touchedDuringRead.current.set(dayKey, touched)
    if (!byDayRef.current[dayKey]) setStatus('loading')
    apiListSupplementCompletions(headerButtonId, localDate).then((server) => {
      if (touchedDuringRead.current.get(dayKey) === touched) touchedDuringRead.current.delete(dayKey)
      if (cancelled) return
      if (server === null) {
        setStatus('error')
        setError('Could not load this day’s checklist. Check your connection and try again.')
        return
      }
      setByDay((prev) => ({ ...prev, [dayKey]: mergeServerDay(prev[dayKey] ?? [], server, touched) }))
      setLoadedDays((prev) => (prev.has(dayKey) ? prev : new Set(prev).add(dayKey)))
      setStatus('ready')
      setError(null)
    })
    return () => {
      cancelled = true
    }
    // `opens` is a dependency on purpose: opening the popover reads the day again.
  }, [opens, dayKey, headerButtonId, localDate])

  const setCompletion = useCallback(
    async (itemKey: SupplementItemKey, done: boolean, note: string): Promise<void> => {
      setError(null)
      const key = dayKey
      touchedDuringRead.current.get(key)?.add(itemKey)
      const optimistic: SupplementCompletion = {
        itemKey,
        localDate,
        done,
        note,
        completedAt: done ? new Date().toISOString() : null,
      }
      // Always writes into the day the change was made for, whichever day is on screen by then.
      const put = (entry: SupplementCompletion | undefined) =>
        setByDay((prev) => putDayCompletion(prev, key, itemKey, entry))
      if (!supabaseConfigured) {
        put(optimistic)
        return
      }
      const before = byDayRef.current[key]?.find((e) => e.itemKey === itemKey)
      const itemLabel = items.find((item) => item.key === itemKey)?.label ?? itemKey
      await serverWrite<SupplementCompletion>({
        failure: `Couldn’t ${done ? 'tick' : 'untick'} “${itemLabel}”.`,
        label: `${done ? 'Tick' : 'Untick'} checklist item “${itemLabel}” for ${localDate}`,
        key: `supplement:${headerButtonId}:${localDate}:${itemKey}`,
        apply: () => put(optimistic),
        rollback: () => put(before),
        run: async () => fromNullable(await apiSetSupplementCompletion(headerButtonId, itemKey, localDate, done, note)),
        onSuccess: (saved) => put(saved),
      })
    },
    [dayKey, headerButtonId, items, localDate],
  )

  const checklist = fullDayChecklist(items, localDate, byDay[dayKey] ?? [])
  return {
    checklist,
    doneCount: checklist.filter((entry) => entry.done).length,
    loaded: !supabaseConfigured || loadedDays.has(dayKey) || byDay[dayKey] !== undefined,
    status,
    error,
    setCompletion,
  }
}
