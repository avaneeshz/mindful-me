import { useCallback, useEffect, useRef, useState } from 'react'
import { apiListSupplementCompletions, apiSetSupplementCompletion } from '@/api/supplements'
import { fullDayChecklist, type SupplementCompletion, type SupplementItemConfig, type SupplementItemKey } from '@/domain/supplements'
import { supabaseConfigured } from '@/lib/supabaseClient'
import { fromNullable, serverWrite } from './serverWrite'

export type SupplementsStatus = 'idle' | 'loading' | 'ready' | 'error'

export interface UseSupplementCompletionsResult {
  /** The full checklist for `localDate`, in this button's own configured item order — untouched items render unchecked. */
  checklist: SupplementCompletion[]
  status: SupplementsStatus
  error: string | null
  setCompletion: (itemKey: SupplementItemKey, done: boolean, note: string) => Promise<void>
}

/**
 * One calendar day's checklist for ONE checklist-category header button
 * (`headerButtonId`/`items` come from that button's own `HeaderButtonConfig`),
 * read from the server. A tick shows at once and is sent straight away; if
 * the server doesn't confirm it, it is undone and an on-screen notice says so.
 * Nothing is stored on the device.
 *
 * `active` gates the network fetch so a popover that has never been opened
 * never issues a request — `ChecklistButton` passes its own `open` state
 * through, same as `NoteButtonPill`.
 */
export function useSupplementCompletions(
  headerButtonId: string,
  items: readonly SupplementItemConfig[],
  localDate: string,
  active: boolean,
): UseSupplementCompletionsResult {
  const [entries, setEntries] = useState<SupplementCompletion[]>([])
  const entriesRef = useRef(entries)
  entriesRef.current = entries
  const [status, setStatus] = useState<SupplementsStatus>('idle')
  const [error, setError] = useState<string | null>(null)
  const hasFetchedRef = useRef<string | null>(null)

  // A different button or day starts empty until the server answers for it.
  useEffect(() => {
    setEntries([])
  }, [headerButtonId, localDate])

  useEffect(() => {
    const fetchKey = `${headerButtonId}:${localDate}`
    if (!active || hasFetchedRef.current === fetchKey) return
    if (!supabaseConfigured) {
      setStatus('ready')
      return
    }
    hasFetchedRef.current = fetchKey
    let cancelled = false
    setStatus('loading')
    apiListSupplementCompletions(headerButtonId, localDate).then((server) => {
      if (cancelled) return
      if (server === null) {
        setStatus('error')
        setError('Could not load today’s checklist. Check your connection and try again.')
        return
      }
      setEntries(server)
      setStatus('ready')
    })
    return () => {
      cancelled = true
    }
  }, [active, headerButtonId, localDate])

  const setCompletion = useCallback(
    async (itemKey: SupplementItemKey, done: boolean, note: string): Promise<void> => {
      setError(null)
      const optimistic: SupplementCompletion = {
        itemKey,
        localDate,
        done,
        note,
        completedAt: done ? new Date().toISOString() : null,
      }
      const put = (entry: SupplementCompletion | undefined) =>
        setEntries((prev) => [...prev.filter((e) => e.itemKey !== itemKey), ...(entry ? [entry] : [])])
      if (!supabaseConfigured) {
        put(optimistic)
        return
      }
      const before = entriesRef.current.find((e) => e.itemKey === itemKey)
      const itemLabel = items.find((item) => item.key === itemKey)?.label ?? itemKey
      await serverWrite<SupplementCompletion>({
        failure: `Couldn’t ${done ? 'tick' : 'untick'} “${itemLabel}”.`,
        label: `${done ? 'Tick' : 'Untick'} checklist item “${itemLabel}” for ${localDate}${note ? ` — ${note}` : ''}`,
        key: `supplement:${headerButtonId}:${localDate}:${itemKey}`,
        apply: () => put(optimistic),
        rollback: () => put(before),
        run: async () => fromNullable(await apiSetSupplementCompletion(headerButtonId, itemKey, localDate, done, note)),
        onSuccess: (saved) => put(saved),
      })
    },
    [headerButtonId, items, localDate],
  )

  return { checklist: fullDayChecklist(items, localDate, entries), status, error, setCompletion }
}
