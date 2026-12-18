import { useEffect, useRef, useState } from 'react'
import { apiListDailyValues, apiSetDailyValue } from '@/api/dailyValues'
import type { DisplayButtonKey } from '@/domain/displayButtons'
import { loadDisplayValue, saveDisplayValue } from '@/lib/displayValuesLocalStore'
import { supabaseConfigured } from '@/lib/supabaseClient'
import { fromNullable, serverWrite } from './serverWrite'

/**
 * A `synced: true` display-value button's (Steps, Protein) per-day number,
 * read from `public.daily_values`. A new value shows at once and is sent
 * straight away; if the server doesn't confirm it, the previous value comes
 * back and an on-screen notice says so. Nothing is stored on the device
 * while a backend is configured; with none, the value lives in the
 * no-backend preview store only.
 *
 * `metricKey` is the `public.daily_values.metric_key` value (`'protein'` or
 * `'steps'`); `buttonKey`/`dayKey` key the no-backend preview store.
 * `enabled` lets `DisplayValueButton` call this hook unconditionally (rules
 * of hooks) while skipping every effect for a button that isn't actually a
 * synced one — never issuing a request for an invalid `metric_key`.
 */
export function useDailyValue(
  metricKey: string,
  buttonKey: DisplayButtonKey,
  dayKey: string,
  enabled: boolean,
): { value: number | null; setValue: (next: number | null) => void } {
  const [value, setShownValue] = useState<number | null>(() =>
    enabled && !supabaseConfigured ? loadDisplayValue(buttonKey, dayKey) : null,
  )
  const valueRef = useRef(value)
  valueRef.current = value
  const hasFetchedRef = useRef<string | null>(null)

  useEffect(() => {
    if (!enabled) return
    setShownValue(supabaseConfigured ? null : loadDisplayValue(buttonKey, dayKey))
  }, [enabled, buttonKey, dayKey])

  // Fetched once per (metric, day-key change).
  useEffect(() => {
    if (!enabled || !supabaseConfigured) return
    if (hasFetchedRef.current === dayKey) return
    hasFetchedRef.current = dayKey
    let cancelled = false
    apiListDailyValues(metricKey).then((entries) => {
      if (cancelled || entries === null) return
      const match = entries.find((entry) => entry.localDate === dayKey)
      setShownValue(match === undefined ? null : match.value)
    })
    return () => {
      cancelled = true
    }
  }, [enabled, metricKey, buttonKey, dayKey])

  function setValue(next: number | null) {
    if (!enabled) return
    if (!supabaseConfigured) {
      saveDisplayValue(buttonKey, dayKey, next)
      setShownValue(next)
      return
    }
    // "Each entry REPLACES the day's value" — the server RPC only accepts a
    // real non-negative integer, so a blank can't be saved there.
    if (next === null) return
    const before = valueRef.current
    void serverWrite({
      failure: `Couldn’t save ${metricKey} for ${dayKey}.`,
      label: `Set ${metricKey} for ${dayKey} to ${next}`,
      key: `dailyValue:${metricKey}:${dayKey}`,
      apply: () => setShownValue(next),
      rollback: () => setShownValue(before),
      run: async () => fromNullable(await apiSetDailyValue(metricKey, dayKey, next)),
    })
  }

  return { value, setValue }
}
