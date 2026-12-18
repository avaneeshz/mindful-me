import { useCallback, useEffect, useRef, useState } from 'react'
import { apiListDailyValues, apiSetDailyValue } from '@/api/dailyValues'
import type { DisplayButtonKey } from '@/domain/displayButtons'
import { listLocalDisplayValues, saveDisplayValue, sortDisplayValueHistory, type DisplayValueHistoryEntry } from '@/lib/displayValuesLocalStore'
import { supabaseConfigured } from '@/lib/supabaseClient'
import { fromNullable, serverWrite } from './serverWrite'

export type DisplayValueHistoryStatus = 'idle' | 'loading' | 'ready' | 'error'

export interface UseDisplayValueHistoryResult {
  /** Every day this button has a value for, most recent first. */
  entries: DisplayValueHistoryEntry[]
  status: DisplayValueHistoryStatus
  error: string | null
  /** The date currently being saved, if any — rule 9's guard, scoped per-row since a history list has many independent rows. */
  pendingDate: string | null
  /** Replaces one past day's value in place — the same "re-entering REPLACES the day's value" contract `useDailyValue.setValue` already has, generalized to an arbitrary day instead of only `dayKey`. */
  updateEntry: (date: string, value: number) => Promise<void>
}

/**
 * "Past days' values, each inline-editable via the existing setter,
 * prefilled" (BACKLOG.md) — the history view for a day-value display button
 * (Steps, Protein; never a `quickLogName` button — see
 * `DisplayValueButton`'s own `SessionHistory` for that shape instead).
 *
 * Reuses the SAME local-first store `useDailyValue`/the plain local-counter
 * path already write through (`lib/displayValuesLocalStore.ts`) rather than
 * a parallel cache — that store already holds one row per calendar day
 * forever (nothing prunes it), so it is already this button's own history.
 * A synced button (currently both Steps and Protein — see
 * `domain/displayButtons.ts`'s `synced` flag) additionally reconciles
 * against the server's authoritative list once per time this history is
 * opened, mirroring `useDailyValue`'s own "server wins once it answers"
 * shape; a non-synced button (none today, but the shape stays generic —
 * `metricKey` irrelevant for one) would never issue a request at all and
 * its history would stay device-only. Branches purely on the `synced`
 * param passed in, never on which specific button this is, so a future
 * button either gets the real sync path or doesn't without this file
 * changing at all.
 */
export function useDisplayValueHistory(
  buttonKey: DisplayButtonKey,
  metricKey: string,
  synced: boolean,
  active: boolean,
): UseDisplayValueHistoryResult {
  // Signed in, a synced button's history is the server's; only the no-backend preview reads the device copy.
  const fromServer = synced && supabaseConfigured
  const [entries, setEntries] = useState<DisplayValueHistoryEntry[]>(() => (fromServer ? [] : listLocalDisplayValues(buttonKey)))
  const entriesRef = useRef(entries)
  entriesRef.current = entries
  const [status, setStatus] = useState<DisplayValueHistoryStatus>('idle')
  const [error, setError] = useState<string | null>(null)
  const [pendingDate, setPendingDate] = useState<string | null>(null)

  // Read again every time the history is opened: a value may have changed since.
  useEffect(() => {
    if (!active) return
    if (!fromServer) {
      setEntries(listLocalDisplayValues(buttonKey))
      setStatus('ready')
      return
    }
    let cancelled = false
    setStatus('loading')
    apiListDailyValues(metricKey).then((server) => {
      if (cancelled) return
      if (server === null) {
        setStatus('error')
        setError('Could not load your saved history. Check your connection and try again.')
        return
      }
      setEntries(sortDisplayValueHistory(Object.fromEntries(server.map((row) => [row.localDate, row.value]))))
      setError(null)
      setStatus('ready')
    })
    return () => {
      cancelled = true
    }
  }, [active, fromServer, metricKey, buttonKey])

  const updateEntry = useCallback(
    async (date: string, value: number): Promise<void> => {
      setError(null)
      if (!fromServer) {
        saveDisplayValue(buttonKey, date, value)
        setEntries(listLocalDisplayValues(buttonKey))
        return
      }
      const before = entriesRef.current.find((e) => e.date === date)
      const put = (next: number | undefined) =>
        setEntries((prev) => {
          const map: Record<string, number> = Object.fromEntries(prev.map((e) => [e.date, e.value]))
          if (next === undefined) delete map[date]
          else map[date] = next
          return sortDisplayValueHistory(map)
        })
      setPendingDate(date)
      await serverWrite({
        failure: `Couldn’t save ${metricKey} for ${date}.`,
        label: `Set ${metricKey} for ${date} to ${value}`,
        key: `dailyValue:${metricKey}:${date}`,
        apply: () => put(value),
        rollback: () => put(before?.value),
        run: async () => fromNullable(await apiSetDailyValue(metricKey, date, value)),
      })
      setPendingDate(null)
    },
    [buttonKey, metricKey, fromServer],
  )

  return { entries, status, error, pendingDate, updateEntry }
}
