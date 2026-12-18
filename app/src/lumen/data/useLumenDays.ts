import { useEffect, useRef, useState } from 'react'
import { apiListScheduledActivitiesWithDates, apiNextActivityStartAfter } from '@/api/scheduledActivities'
import type { ActivityRef, CommitContext } from '@/domain/scheduling'
import type { ScheduledActivity } from '@/domain/types'
import { dateFromLocalDateISO, localDateISO, localMinutesOf } from '@/lib/localTime'
import { loadLocalActivities, saveLocalActivities } from '@/state/localPersistence'
import type { SyncIntent } from '@/state/sync'
import { activitySyncState, pendingActivityIds, pendingDeleteActivityIds, type SyncQueue } from '@/state/syncQueue'
import { useSyncQueue } from '@/state/useSyncQueue'
import { supabaseConfigured } from '@/lib/supabaseClient'
import { inFlightActivityIds, sendActivityWrite } from '@/state/boardWrites'
import { dismissWriteFailure, reportWriteFailure } from '@/state/writeFailures'
import { addDaysISO, daysBetweenISO, LUMEN_AXIS_END, lumenDayDates, lumenHorizonCapFrom } from '@/lumen/domain/lumenDay'
import { reconcileDays } from '@/lumen/domain/reconcileDays'
import {
  applyRemove,
  applyWrite,
  findStored,
  planCreate,
  planUpdate,
  type CreatePlan,
  type PlanFailure,
  type UpdatePlan,
} from '@/lumen/domain/lumenWrites'

type ByDate = Record<string, ScheduledActivity[]>

export interface LumenDays {
  /** Every loaded calendar date's activities, keyed `YYYY-MM-DD` — at least the viewed Lumen day's three dates. */
  byDate: Readonly<ByDate>
  /** Every write not yet confirmed on the server — the same queue Classic shows. */
  syncQueue: SyncQueue
  /** Axis minute where a stretch is stopped by the first activity logged after the loaded dates (or a far-off cap when none). */
  horizonCap: number
  retrySyncNow: () => void
  syncStateOf: (id: string) => 'synced' | 'pending' | 'failed'
  create: (input: { activity: ActivityRef; start: number; durationMinutes: number; context?: CommitContext }) => CreatePlan | PlanFailure
  update: (
    id: string,
    changes: { start?: number; durationMinutes?: number; path?: string[]; context?: CommitContext },
  ) => UpdatePlan | PlanFailure
  /** Removes an activity (recoverable server-side for 30 days, rule 11). Returns what `restore` needs to undo it. */
  remove: (id: string) => { date: string; activity: ScheduledActivity } | null
  restore: (removed: { date: string; activity: ScheduledActivity }) => void
  toggleComplete: (id: string) => void
  setReflection: (id: string, card: number, note: string) => void
  removeReflection: (id: string, card: number) => void
}

/** The no-backend preview's on-device copy of one date. Signed in, nothing is kept on the device. */
function loadDate(date: string): ScheduledActivity[] {
  if (supabaseConfigured) return []
  return loadLocalActivities(dateFromLocalDateISO(date)) ?? []
}

/** Takes `id` off every date, then puts `version` back on its date (`null` = leave it off). */
function putVersion(map: ByDate, id: string, version: { date: string; activity: ScheduledActivity } | null): ByDate {
  const next: ByDate = {}
  for (const [date, list] of Object.entries(map)) next[date] = list.filter((a) => a.id !== id)
  if (version) next[version.date] = [...(next[version.date] ?? []), version.activity]
  return next
}

/**
 * The real schedule behind one Lumen day — the Lumen counterpart of
 * Classic's `BoardProvider`, over the same storage, API and sync queue.
 *
 * Read from the server, bounded to the three dates a Lumen day needs
 * (rule 8). Every change shows at once and is sent straight to the server
 * (`state/boardWrites.ts`); if the server doesn't confirm it, the activity
 * goes back to how it was and an on-screen notice names what failed. Nothing
 * is kept on the device. With no backend configured, the same per-date
 * preview store Classic uses keeps the data instead.
 *
 * `disabled` (tests / previews) keeps everything in memory.
 */
export function useLumenDays(dayISO: string, disabled = false): LumenDays {
  const sync = useSyncQueue(disabled)
  const [byDate, setByDate] = useState<ByDate>(() => {
    const { prev, day, next } = lumenDayDates(dayISO)
    return disabled ? {} : { [prev]: loadDate(prev), [day]: loadDate(day), [next]: loadDate(next) }
  })
  // Always the latest map, for writes (which compute the next map
  // synchronously so they can persist and enqueue in the same step) and for
  // the async reconcile below, which must merge against whatever the person
  // did while the request was in flight.
  const byDateRef = useRef(byDate)
  byDateRef.current = byDate
  const [horizonCap, setHorizonCap] = useState(LUMEN_AXIS_END)
  const horizonCapRef = useRef(horizonCap)
  horizonCapRef.current = horizonCap

  // How far past the loaded dates a stretch may reach: the first activity
  // logged after them, however many days ahead (single-row read, rule 8).
  // Reset per viewed day; offline, only what is stored locally is known.
  useEffect(() => {
    if (disabled) return
    let cancelled = false
    setHorizonCap(LUMEN_AXIS_END)
    horizonCapRef.current = LUMEN_AXIS_END
    const { next } = lumenDayDates(dayISO)
    const localStarts: number[] = []
    for (let offset = 2; offset <= 3; offset += 1) {
      for (const a of loadDate(addDaysISO(dayISO, offset))) {
        if (a.durationMinutes > 0) localStarts.push((offset) * 1440 + a.startMinutes)
      }
    }
    ;(async () => {
      const found = await apiNextActivityStartAfter(dateFromLocalDateISO(addDaysISO(next, 1)))
      if (cancelled) return
      const server =
        found === null || found === undefined ? [] : [daysBetweenISO(dayISO, localDateISO(found)) * 1440 + localMinutesOf(found)]
      // Unknown (offline): stop at the last locally stored day rather than guess further.
      const cap = lumenHorizonCapFrom(found === undefined ? [...localStarts, 4 * 1440] : [...localStarts, ...server])
      setHorizonCap(cap)
      horizonCapRef.current = cap
    })()
    return () => {
      cancelled = true
    }
  }, [dayISO, disabled])

  /** Replaces the given dates in the map, persisting exactly those — the one place local state changes. */
  function commit(changed: Record<string, ScheduledActivity[]>): void {
    if (Object.keys(changed).length === 0) return
    const next = { ...byDateRef.current, ...changed }
    byDateRef.current = next
    setByDate(next)
    if (disabled || supabaseConfigured) return
    for (const [date, list] of Object.entries(changed)) saveLocalActivities(dateFromLocalDateISO(date), list)
  }

  /** Puts one activity on screen as a given version — how a change the server didn't confirm is undone, and how Retry shows it again. */
  function show(id: string, version: { date: string; activity: ScheduledActivity } | null): void {
    const next = putVersion(byDateRef.current, id, version)
    byDateRef.current = next
    setByDate(next)
  }

  // Newly viewed day: fill in any of its three dates not loaded yet, from
  // this device's cache.
  useEffect(() => {
    if (disabled) return
    const { prev, day, next } = lumenDayDates(dayISO)
    const missing = [prev, day, next].filter((date) => byDateRef.current[date] === undefined)
    if (missing.length === 0) return
    const loaded = Object.fromEntries(missing.map((date) => [date, loadDate(date)]))
    const merged = { ...byDateRef.current, ...loaded }
    byDateRef.current = merged
    setByDate(merged)
  }, [dayISO, disabled])

  // Background reconcile with the server, per viewed day. A failure (or no
  // backend configured — the API returns null) simply leaves the local data
  // in place; the app already works from that alone.
  const [loadTick, setLoadTick] = useState(0)
  const loadNoticeRef = useRef<string | null>(null)
  useEffect(() => {
    if (disabled) return
    let cancelled = false
    const { prev, day, next } = lumenDayDates(dayISO)
    const dates = [prev, day, next]
    ;(async () => {
      const server = await apiListScheduledActivitiesWithDates(
        dateFromLocalDateISO(prev),
        dateFromLocalDateISO(addDaysISO(next, 1)),
      )
      if (cancelled) return
      if (loadNoticeRef.current) dismissWriteFailure(loadNoticeRef.current)
      loadNoticeRef.current = null
      if (server === null) {
        if (supabaseConfigured) {
          loadNoticeRef.current = reportWriteFailure({
            title: 'Couldn’t load your timeline.',
            reason: 'What you see may be incomplete. Check your connection and try again.',
            retry: () => setLoadTick((n) => n + 1),
          })
        }
        return
      }
      const local = Object.fromEntries(dates.map((date) => [date, byDateRef.current[date] ?? loadDate(date)]))
      // Only a change still waiting for the server's answer is kept over the server's copy.
      const inFlight = inFlightActivityIds()
      const merged = reconcileDays(
        dates,
        local,
        server,
        new Set([...inFlight.save, ...pendingActivityIds(sync.queueRef.current)]),
        new Set([...inFlight.delete, ...pendingDeleteActivityIds(sync.queueRef.current)]),
      )
      commit(merged)
    })()
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dayISO, disabled, loadTick])

  /**
   * Sends the writes for one change. `before`/`after` are the activity's
   * versions either side of it (`null` = not on screen).
   */
  function enqueue(
    intents: SyncIntent[],
    date: string,
    id: string,
    before: { date: string; activity: ScheduledActivity } | null,
    after: { date: string; activity: ScheduledActivity } | null,
  ) {
    if (disabled) return
    if (!supabaseConfigured) {
      sync.enqueue(intents, date)
      return
    }
    const name = (after ?? before)?.activity.name ?? 'this activity'
    for (const intent of intents) {
      void sendActivityWrite(intent, dateFromLocalDateISO(date), {
        name,
        apply: () => show(id, after),
        rollback: () => show(id, before),
      })
    }
  }

  function create(input: Parameters<LumenDays['create']>[0]) {
    const plan = planCreate(dayISO, byDateRef.current, input, horizonCapRef.current)
    if (!plan.ok) return plan
    commit(applyWrite(byDateRef.current, plan.activity, plan.date))
    enqueue([{ kind: 'create', activity: plan.activity }], plan.date, plan.activity.id, null, { date: plan.date, activity: plan.activity })
    return plan
  }

  function update(id: string, changes: Parameters<LumenDays['update']>[1]) {
    const plan = planUpdate(dayISO, byDateRef.current, id, changes, horizonCapRef.current)
    if (!plan.ok) return plan
    const stored = findStored(byDateRef.current, id)
    commit(applyWrite(byDateRef.current, plan.activity, plan.toDate, plan.fromDate))
    // Same split Classic's `deriveSyncIntents` makes: quality, symptoms,
    // notes and field selections ride inside `reschedule`; flags and
    // completion have their own calls.
    const intents: SyncIntent[] = [{ kind: 'reschedule', activity: plan.activity }]
    if ((plan.before.flags[0] ?? null) !== (plan.activity.flags[0] ?? null)) intents.push({ kind: 'flags', activity: plan.activity })
    if (plan.before.status !== plan.activity.status) intents.push({ kind: 'status', activity: plan.activity })
    enqueue(intents, plan.toDate, id, stored, { date: plan.toDate, activity: plan.activity })
    return plan
  }

  function remove(id: string) {
    const stored = findStored(byDateRef.current, id)
    if (!stored) return null
    commit(applyRemove(byDateRef.current, id))
    enqueue([{ kind: 'delete', id }], stored.date, id, stored, null)
    return stored
  }

  function restore(removed: { date: string; activity: ScheduledActivity }) {
    commit(applyWrite(byDateRef.current, removed.activity, removed.date))
    enqueue([{ kind: 'restore', id: removed.activity.id }], removed.date, removed.activity.id, null, removed)
  }

  function toggleComplete(id: string) {
    const stored = findStored(byDateRef.current, id)
    if (!stored) return
    const activity: ScheduledActivity = {
      ...stored.activity,
      status: stored.activity.status === 'completed' ? 'planned' : 'completed',
    }
    commit(applyWrite(byDateRef.current, activity, stored.date))
    enqueue([{ kind: 'status', activity }], stored.date, id, stored, { date: stored.date, activity })
  }

  function setReflection(id: string, card: number, note: string) {
    const stored = findStored(byDateRef.current, id)
    if (!stored) return
    const others = stored.activity.reflections.filter((entry) => entry.card !== card)
    const activity = { ...stored.activity, reflections: [...others, { card, note }] }
    commit(applyWrite(byDateRef.current, activity, stored.date))
    enqueue([{ kind: 'addReflection', scheduledActivityId: id, card, note }], stored.date, id, stored, { date: stored.date, activity })
  }

  function removeReflection(id: string, card: number) {
    const stored = findStored(byDateRef.current, id)
    if (!stored) return
    const activity = { ...stored.activity, reflections: stored.activity.reflections.filter((entry) => entry.card !== card) }
    commit(applyWrite(byDateRef.current, activity, stored.date))
    enqueue([{ kind: 'removeReflection', scheduledActivityId: id, card }], stored.date, id, stored, { date: stored.date, activity })
  }

  return {
    byDate,
    syncQueue: sync.queue,
    horizonCap,
    retrySyncNow: sync.retryNow,
    syncStateOf: (id) => {
      if (inFlightActivityIds().save.has(id)) return 'pending'
      const state = activitySyncState(sync.queue, id)
      return state === 'rejected' ? 'failed' : state
    },
    create,
    update,
    remove,
    restore,
    toggleComplete,
    setReflection,
    removeReflection,
  }
}
