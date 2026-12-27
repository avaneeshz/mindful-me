import { useCallback, useEffect, useRef, useState } from 'react'
import {
  apiCopyActivity,
  apiDeleteActivity,
  apiListActivities,
  apiMoveActivity,
  apiMoveSubtype,
  apiProvisionDefaultActivities,
  apiCreateActivity,
  apiReorderActivities,
  apiSetActivityColor,
  apiSetActivityHidden,
  apiSetActivityNoteLabels,
  apiUpdateActivity,
} from '@/api/activityHierarchy'
import { ACTIVITY_CARDS, CATEGORY_ORDER } from '@/data/activities'
import { generateId } from '@/domain/scheduling'
import { collectSubtreeIds, type ActivityPlace, type ActivityRow } from '@/domain/pickerHierarchy'
import { supabaseConfigured } from '@/lib/supabaseClient'
import { fromBoolean, fromReasoned, serverWrite, type WriteOutcome } from './serverWrite'

/** The sentence for a server refusal of a clashing activity name. */
const duplicateName = (name: string) => (reason: string): string | undefined =>
  reason === 'duplicate_name' ? `“${name}” is already the name of one of your other activities. Try a different name.` : undefined

export type ActivityHierarchyStatus = 'idle' | 'loading' | 'ready' | 'error'

export interface UseActivityHierarchyResult {
  activities: ActivityRow[]
  status: ActivityHierarchyStatus
  error: string | null
  addActivity: (input: { name: string; tileId?: string | null; parentId?: string | null }) => ActivityRow
  renameActivity: (id: string, name: string) => void
  /** A built-in icon key or an uploaded icon (`custom:<id>`). */
  setActivityIcon: (id: string, iconKey: string) => void
  /** `null` clears the activity's own colour so it inherits again. */
  setActivityColor: (id: string, color: string | null) => void
  /** Titles this activity's own notes; `second` null removes the second note. */
  setActivityNoteLabels: (id: string, first: string | null, second: string | null) => void
  hideActivity: (id: string) => void
  unhideActivity: (id: string) => void
  /** Resolves with whether the server kept the new order. */
  reorder: (orderedIds: string[]) => Promise<boolean>
  deleteActivity: (id: string) => Promise<{ ok: true } | { ok: false; reason: 'has_history' | 'unreachable' }>
  /**
   * Copies activities (forms only — never their logged history) into a tile of the frame on
   * screen, or into an activity as subtypes. The sources may belong to any frame. Needs a connection: the server builds the copy
   * and its " (n)" name.
   */
  copyActivities: (sourceIds: readonly string[], place: ActivityPlace) => Promise<CopyResult>
  /** Moves activities (and their logged history) to another tile of this frame, and subtypes to another activity or out to a tile. */
  moveActivities: (ids: readonly string[], place: ActivityPlace) => Promise<BulkResult>
  /** Re-reads the list from the server (after a server-side copy). */
  reload: () => Promise<void>
}

/** Outcome of copying several activities: the new ones, and a message when not all were made. */
export interface CopyResult {
  created: string[]
  error: string | null
}

/** Outcome of moving several activities: how many landed, and a message when not all did. */
export interface BulkResult {
  done: number
  error: string | null
}

const OFFLINE_MESSAGE = 'Copying and moving need a connection — try again once you’re online.'

/** Read-only preview from the legacy static catalog, same rationale as `useTiles`'s `localOnlyDefaults` — usable with zero backend (rule 6), but mutations don't persist anywhere without a real `activities` row. Reuses `ACTIVITY_CARDS`' own `sub`/`third` shape, generating stable synthetic ids by path rather than real uuids (never sent anywhere). */
function localOnlyDefaults(): ActivityRow[] {
  const rows: ActivityRow[] = []
  const order: Partial<Record<string, number>> = {}
  const nextOrder = (key: string): number => {
    const value = (order[key] ?? -1) + 1
    order[key] = value
    return value
  }

  for (const card of ACTIVITY_CARDS) {
    const topId = `local:${card.name}`
    rows.push({
      id: topId,
      name: card.name,
      tileId: card.categoryId,
      parentId: null,
      iconKey: null,
      hidden: false,
      sortOrder: nextOrder(card.categoryId),
      disappearMode: card.disappear.mode === 'auto' ? 'auto' : 'manual',
      disappearLimit: card.disappear.mode === 'auto' ? card.disappear.limit : null,
    })
    for (const sub of card.sub ?? []) {
      const subId = `local:${card.name}/${sub}`
      rows.push({
        id: subId,
        name: sub,
        tileId: null,
        parentId: topId,
        iconKey: null,
        hidden: false,
        sortOrder: nextOrder(topId),
        disappearMode: 'manual',
        disappearLimit: null,
      })
      for (const third of card.third?.[sub] ?? []) {
        rows.push({
          id: `local:${card.name}/${sub}/${third}`,
          name: third,
          tileId: null,
          parentId: subId,
          iconKey: null,
          hidden: false,
          sortOrder: nextOrder(subId),
          disappearMode: 'manual',
          disappearLimit: null,
        })
      }
    }
  }
  // CATEGORY_ORDER unused directly here (tile grouping already comes from
  // card.categoryId matching each local-only tile's own id) — imported only
  // so a future reviewer can see at a glance this stays in sync with the
  // same 9 ids `useTiles`'s own local-only preview uses.
  void CATEGORY_ORDER
  return rows
}

/**
 * The effective per-user activity tree, flat (see `domain/pickerHierarchy.ts`
 * for turning this into a per-tile tree). Same shape as `useTiles`: fetch +
 * provision-on-empty from the server, optimistic in-memory updates, a static
 * read-only preview with zero backend configured.
 */
export function useActivityHierarchy(): UseActivityHierarchyResult {
  const [activities, setActivities] = useState<ActivityRow[]>(() => (supabaseConfigured ? [] : localOnlyDefaults()))
  const [status, setStatus] = useState<ActivityHierarchyStatus>('idle')
  const [error, setError] = useState<string | null>(null)
  const hasFetchedRef = useRef(false)

  useEffect(() => {
    if (hasFetchedRef.current) return
    if (!supabaseConfigured) {
      setStatus('ready')
      return
    }
    hasFetchedRef.current = true
    let cancelled = false
    setStatus('loading')

    async function loadAndProvisionIfNeeded(): Promise<void> {
      let server = await apiListActivities()
      if (cancelled) return
      if (server === null) {
        setStatus('error')
        setError('Could not load your activities right now.')
        return
      }
      if (server.length === 0) {
        const provisioned = await apiProvisionDefaultActivities()
        if (cancelled) return
        if (provisioned) {
          server = await apiListActivities()
          if (cancelled) return
        }
      }
      if (server === null) {
        setStatus('error')
        setError('Could not load your activities right now.')
        return
      }
      setActivities(server)
      setStatus('ready')
    }

    void loadAndProvisionIfNeeded()
    return () => {
      cancelled = true
    }
  }, [])

  // Removes a node AND every descendant already added under it locally —
  // shared by `deleteActivity` (a real server-confirmed delete cascades to
  // the whole subtree server-side too) and `addActivity`'s own
  // `duplicate_name` rollback below (found in code review: rolling back
  // just the rejected parent left any sub-activity the user had already
  // added under it, before the rejection came back, as an invisible orphan
  // referencing a `parentId` that no longer exists).
  const removeSubtreeLocally = useCallback((id: string): void => {
    // `collectSubtreeIds` (found in code review: this used to hand-roll the
    // exact same fixed-point walk `pickerHierarchy.ts` already provides,
    // tested, and this file's own sibling `ActivityLibraryPanel.tsx` already
    // uses) already returns `id` itself plus every descendant.
    setActivities((prev) => {
      const removed = new Set(collectSubtreeIds(prev, id))
      return prev.filter((a) => !removed.has(a.id))
    })
  }, [])

  const activitiesRef = useRef(activities)
  activitiesRef.current = activities

  const addActivity = useCallback(
    (input: { name: string; tileId?: string | null; parentId?: string | null }): ActivityRow => {
      const id = generateId()
      const siblings = activitiesRef.current.filter(
        (a) => a.tileId === (input.tileId ?? null) && a.parentId === (input.parentId ?? null),
      )
      const maxSortOrder = siblings.reduce((max, a) => Math.max(max, a.sortOrder), -1)
      const created: ActivityRow = {
        id,
        name: input.name,
        tileId: input.tileId ?? null,
        parentId: input.parentId ?? null,
        iconKey: null,
        hidden: false,
        sortOrder: maxSortOrder + 1,
        // No disappear-rule editing UI yet (deferred — see BACKLOG.md); every
        // newly-created activity starts `manual` (never auto-hides), the
        // same safe default the server applies.
        disappearMode: 'manual',
        disappearLimit: null,
      }
      if (!supabaseConfigured) {
        setActivities((prev) => [...prev, created])
        return created
      }
      void serverWrite({
        failure: `Couldn’t add activity “${input.name}”.`,
        label: `Add activity “${input.name}”`,
        key: `activity:${id}`,
        apply: () => setActivities((prev) => (prev.some((a) => a.id === id) ? prev : [...prev, created])),
        // Also drops any sub-activity already added under it before the answer came back.
        rollback: () => removeSubtreeLocally(id),
        run: async () =>
          fromReasoned(await apiCreateActivity({ id, name: input.name, tileId: input.tileId, parentId: input.parentId }), duplicateName(input.name)),
      })
      return created
    },
    [removeSubtreeLocally],
  )

  /** Changes one activity's fields on screen, sends them, and restores its previous fields if the server doesn't confirm. */
  const patchActivity = useCallback(
    (id: string, patch: Partial<ActivityRow>, words: { failure: string; label: string }, run: () => Promise<WriteOutcome<unknown>>): void => {
      if (!supabaseConfigured) {
        setActivities((prev) => prev.map((a) => (a.id === id ? { ...a, ...patch } : a)))
        return
      }
      const before = activitiesRef.current.find((a) => a.id === id)
      const previous: Partial<ActivityRow> = before
        ? Object.fromEntries(Object.keys(patch).map((k) => [k, before[k as keyof ActivityRow]]))
        : {}
      void serverWrite({
        ...words,
        key: `activity:${id}`,
        apply: () => setActivities((prev) => prev.map((a) => (a.id === id ? { ...a, ...patch } : a))),
        rollback: () => setActivities((prev) => prev.map((a) => (a.id === id ? { ...a, ...previous } : a))),
        run,
      })
    },
    [],
  )

  const nameOf = (id: string): string => activitiesRef.current.find((a) => a.id === id)?.name ?? 'this activity'

  const renameActivity = useCallback(
    (id: string, name: string): void =>
      patchActivity(id, { name }, { failure: `Couldn’t rename “${nameOf(id)}” to “${name}”.`, label: `Rename activity to “${name}”` }, async () =>
        fromReasoned(await apiUpdateActivity(id, name), duplicateName(name)),
      ),
    [patchActivity],
  )

  const setActivityColor = useCallback(
    (id: string, color: string | null): void =>
      patchActivity(
        id,
        { color },
        { failure: `Couldn’t change the colour of “${nameOf(id)}”.`, label: `Set activity colour${color ? ` ${color}` : ' to default'}` },
        async () => fromBoolean(await apiSetActivityColor(id, color)),
      ),
    [patchActivity],
  )

  const setActivityIcon = useCallback(
    (id: string, iconKey: string): void => {
      const row = activitiesRef.current.find((a) => a.id === id)
      if (!row) return
      patchActivity(id, { iconKey }, { failure: `Couldn’t change the icon of “${row.name}”.`, label: `Change icon of “${row.name}”` }, async () =>
        fromReasoned(await apiUpdateActivity(id, row.name, iconKey), duplicateName(row.name)),
      )
    },
    [patchActivity],
  )

  const setActivityNoteLabels = useCallback(
    (id: string, first: string | null, second: string | null): void =>
      patchActivity(
        id,
        { noteLabel: first, secondNoteLabel: second },
        {
          failure: `Couldn’t save the note titles for “${nameOf(id)}”.`,
          label: `Set note titles: ${[first, second].filter(Boolean).join(', ') || '(none)'}`,
        },
        async () => fromBoolean(await apiSetActivityNoteLabels(id, first, second)),
      ),
    [patchActivity],
  )

  const setHidden = useCallback(
    (id: string, hidden: boolean): void =>
      patchActivity(
        id,
        { hidden },
        { failure: `Couldn’t ${hidden ? 'hide' : 'restore'} “${nameOf(id)}”.`, label: `${hidden ? 'Hide' : 'Restore'} activity “${nameOf(id)}”` },
        async () => fromBoolean(await apiSetActivityHidden(id, hidden)),
      ),
    [patchActivity],
  )

  const hideActivity = useCallback((id: string) => setHidden(id, true), [setHidden])
  const unhideActivity = useCallback((id: string) => setHidden(id, false), [setHidden])

  const reorder = useCallback(async (orderedIds: string[]): Promise<boolean> => {
    const orderIndex = new Map(orderedIds.map((id, index) => [id, index]))
    const apply = () => setActivities((prev) => prev.map((a) => (orderIndex.has(a.id) ? { ...a, sortOrder: orderIndex.get(a.id)! } : a)))
    if (!supabaseConfigured) {
      apply()
      return true
    }
    const previousOrder = new Map(activitiesRef.current.map((a) => [a.id, a.sortOrder]))
    const saved = await serverWrite({
      failure: 'Couldn’t save the new activity order.',
      label: 'Reorder activities',
      key: 'activity:order',
      apply,
      rollback: () => setActivities((prev) => prev.map((a) => (previousOrder.has(a.id) ? { ...a, sortOrder: previousOrder.get(a.id)! } : a))),
      run: async () => fromBoolean(await apiReorderActivities(orderedIds)),
    })
    return saved.ok
  }, [])

  const deleteActivity = useCallback(
    async (id: string): Promise<{ ok: true } | { ok: false; reason: 'has_history' | 'unreachable' }> => {
      // Zero backend configured (rule 6): every OTHER mutation here
      // (add/rename/hide/reorder) updates local state unconditionally —
      // delete used to be the one exception, returning an `'unreachable'`
      // error that implied a transient problem a retry could fix, when in
      // this mode it never can (found in review). There's no real
      // server-side history to check in this mode either, so the delete
      // always succeeds locally, consistent with the rest of the preview.
      if (!supabaseConfigured) {
        removeSubtreeLocally(id)
        return { ok: true }
      }
      const result = await apiDeleteActivity(id)
      if (result.ok) removeSubtreeLocally(id)
      return result
    },
    [removeSubtreeLocally],
  )

  const reload = useCallback(async (): Promise<void> => {
    const server = await apiListActivities()
    if (server === null) return
    setActivities(server)
  }, [])

  const copyActivities = useCallback(
    async (sourceIds: readonly string[], place: ActivityPlace): Promise<CopyResult> => {
      if (!supabaseConfigured) return { created: [], error: OFFLINE_MESSAGE }
      const created: string[] = []
      let error: string | null = null
      for (const sourceId of sourceIds) {
        const id = generateId()
        const result = await apiCopyActivity(sourceId, place, id)
        if (result.ok) created.push(id)
        else {
          error =
            result.reason === 'not_found'
              ? 'The copied activity no longer exists.'
              : result.reason === 'invalid_target'
                ? 'It can’t be pasted there.'
                : OFFLINE_MESSAGE
          break
        }
      }
      if (created.length > 0) await reload()
      return { created, error }
    },
    [reload],
  )

  const moveActivities = useCallback(
    async (ids: readonly string[], place: ActivityPlace): Promise<BulkResult> => {
      if (!supabaseConfigured) return { done: 0, error: OFFLINE_MESSAGE }
      let done = 0
      let error: string | null = null
      for (const id of ids) {
        const row = activitiesRef.current.find((a) => a.id === id)
        // An activity stays an activity: its logs and form need it to be one. Only a copy goes inside another.
        const result =
          'tileId' in place && row?.parentId === null ? await apiMoveActivity(id, place.tileId) : await apiMoveSubtype(id, place)
        if (result.ok) done += 1
        else {
          error =
            result.reason === 'duplicate_name'
              ? 'parentId' in place
                ? `It already has a subtype called ${row?.name ?? 'that'}.`
                : `You already have an activity called ${row?.name ?? 'that'}.`
              : result.reason === 'not_found'
                ? 'The activity no longer exists.'
                : result.reason === 'invalid_target'
                  ? 'It can’t be moved there.'
                  : OFFLINE_MESSAGE
          break
        }
      }
      if (done > 0) await reload()
      return { done, error }
    },
    [reload],
  )

  return { activities, status, error, copyActivities, moveActivities, reload, addActivity, renameActivity, setActivityIcon, setActivityColor, setActivityNoteLabels, hideActivity, unhideActivity, reorder, deleteActivity }
}
