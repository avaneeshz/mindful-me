import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  apiDeleteHeaderButton,
  apiListHeaderButtonGroups,
  apiListHeaderButtons,
  apiListTileHeaderButtonGroups,
  apiProvisionDefaultHeaderButtons,
  type CreateHeaderButtonInput,
  type HeaderButtonNoteFieldInput,
  type UpdateHeaderButtonInput,
} from '@/api/headerButtons'
import {
  DEFAULT_HEADER_BUTTONS,
  DEFAULT_HEADER_BUTTON_GROUPS,
  applyLayout,
  buttonTileCard,
  groupHeaderButtons,
  groupTileCard,
  isUuid,
  layoutFromRows,
  noteLabelsFromFields,
  partitionHeaderButtons,
  reassignGroup,
  sortGroups,
  withActivityNotes,
  type HeaderButtonConfig,
  type HeaderButtonGroup,
  type HeaderButtonLayout,
  type HeaderButtonNoteField,
} from '@/domain/headerButtons'
import { dedupeHeaderButtonInput, duplicatesRemovedNotice, type NewHeaderButtonInput } from '@/domain/headerButtonForm'
import { rowForLoggedActivity } from '@/domain/colors'
import { reconcileList } from '@/domain/reconcileList'
import { generateId } from '@/domain/scheduling'
import {
  loadLocalHeaderButtonGroups,
  loadLocalHeaderButtons,
  saveLocalHeaderButtonGroups,
  saveLocalHeaderButtons,
} from '@/lib/headerButtonsLocalStore'
import { isWriteRejection } from '@/api/headerButtons'
import { supabaseConfigured } from '@/lib/supabaseClient'
import { useOptionalPickerData } from './PickerDataContext'
import { getPendingIds, writeThrough } from './pendingWrites'

/** One State Tile's buttons and categories — the same shape the header renders from. */
export interface TileBoard {
  visible: HeaderButtonConfig[]
  hidden: HeaderButtonConfig[]
  groups: HeaderButtonGroup[]
}

export type DeleteHeaderButtonResult = { ok: true } | { ok: false; reason: 'has_history' | 'unreachable' }

export type HeaderButtonsStatus = 'idle' | 'loading' | 'ready' | 'error'

export interface UseHeaderButtonsResult {
  /** This user's effective button list, in their own chosen order — what the header row renders. */
  visible: HeaderButtonConfig[]
  /** Every note button, tile-scoped and hidden ones included — what the note-type/label lookups read. */
  noteButtons: HeaderButtonConfig[]
  /** Every button the user has, tile-scoped and hidden ones included — what the display-value registry reads. */
  allButtons: HeaderButtonConfig[]
  /**
   * A State Tile's own board: its buttons (visible and hidden) and its own categories, in the user's order.
   * Never part of `visible`/`hidden`/`groups`, which are the header's.
   */
  tileBoard: (card: number) => TileBoard
  /** Gives a tile its first category (once the lists have loaded), so a button always has somewhere to go. */
  ensureTileGroup: (card: number) => void
  /** Buttons this user has hidden — edit mode's own "Hidden" section, so a hide is never a dead end. */
  hidden: HeaderButtonConfig[]
  /** The header's own categories, in their order. Always at least one. */
  groups: HeaderButtonGroup[]
  status: HeaderButtonsStatus
  error: string | null
  clearError: () => void
  /** Set when a save dropped repeated values (see `dedupeHeaderButtonInput`); cleared by the next save. */
  notice: string | null
  /** `groupId` — the category the new button goes into; omitted, it goes into the first one. */
  addButton: (input: NewHeaderButtonInput, groupId?: string | null) => HeaderButtonConfig
  updateButton: (input: UpdateHeaderButtonInput & { category: HeaderButtonConfig['category'] }) => void
  hideButton: (id: string) => void
  unhideButton: (id: string) => void
  /** Permanent. Refused (`has_history`) while the button still has logged data — it stays hidden instead. */
  deleteButton: (id: string) => Promise<DeleteHeaderButtonResult>
  /** One full reorder (the whole visible list's new order), not a per-row move — see `reorder_header_buttons`'s own doc comment. */
  reorder: (orderedIds: string[]) => void
  /** One drag or move: which category each visible button now lives in, and their order. */
  arrange: (layout: HeaderButtonLayout) => void
  /** `tileCard` makes it one of that State Tile's categories; omitted, it is one of the header's. */
  addGroup: (name: string, tileCard?: number | null) => HeaderButtonGroup
  renameGroup: (id: string, name: string) => void
  /** Its buttons (hidden ones too) move to `moveToId`, or the first other category. The last category can't be deleted. */
  deleteGroup: (id: string, moveToId?: string) => void
  reorderGroups: (orderedIds: string[]) => void
  /** Reads buttons and categories from the server again (after a paste, which happens server-side). */
  reload: () => void
}

/**
 * The effective per-user header-button list: local-first (rule 6, same as
 * every other control in this app) with a background sync, generalizing
 * `useNoteEntries`/`useDailyValue`'s own "local cache instant, server
 * reconciles once it answers" shape from one control's data to the set of
 * controls itself. Starts from `DEFAULT_HEADER_BUTTONS` (or this device's
 * own last-known snapshot) so the header renders instantly with zero
 * backend configured — additive capability, never a blocking fetch.
 */
export function useHeaderButtons(): UseHeaderButtonsResult {
  const [all, setAll] = useState<HeaderButtonConfig[]>(() => loadLocalHeaderButtons() ?? [...DEFAULT_HEADER_BUTTONS])
  const [groups, setGroups] = useState<HeaderButtonGroup[]>(
    () => loadLocalHeaderButtonGroups() ?? [...DEFAULT_HEADER_BUTTON_GROUPS],
  )
  const [status, setStatus] = useState<HeaderButtonsStatus>('idle')
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const hasFetchedRef = useRef(false)
  const [reloadTick, setReloadTick] = useState(0)
  const reload = useCallback(() => {
    hasFetchedRef.current = false
    setReloadTick((n) => n + 1)
  }, [])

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
      let server = await apiListHeaderButtons()
      if (cancelled) return
      if (server === null) {
        setStatus('error')
        setError('Could not load your header buttons — showing what’s saved on this device.')
        return
      }
      // A genuinely empty list (not a failure — see `apiListHeaderButtons`'s
      // own null-vs-[] contract) means this user has never been provisioned:
      // give them their own copy of the default set, then re-fetch. Every
      // `header_buttons` row is unconditionally theirs from the moment it's
      // created — no "shared default" distinction anywhere downstream of
      // this (see `domain/headerButtons.ts`'s own doc comment).
      if (server.length === 0) {
        const provisioned = await apiProvisionDefaultHeaderButtons()
        if (cancelled) return
        if (provisioned) {
          server = await apiListHeaderButtons()
          if (cancelled) return
        }
      }
      if (server === null) {
        setStatus('error')
        setError('Could not load your header buttons — showing what’s saved on this device.')
        return
      }
      // The server answers for everything it has confirmed — but never erases
      // a button, edit, hide or reorder it hasn't confirmed yet. The device's
      // own copy (updated synchronously on every change) is the "local" side.
      const local = loadLocalHeaderButtons() ?? []
      const pending = getPendingIds('headerButton')
      const protectedIds = pending.save.has('order') ? new Set([...pending.save, ...local.map((b) => b.id)]) : pending.save
      const merged = reconcileList(local, server, protectedIds, pending.delete, (b) => b.id)
      setAll(merged)
      saveLocalHeaderButtons(merged)

      // Categories are read after the buttons: provisioning creates the first
      // one server-side. A failed read keeps this device's copy. The header's
      // and each State Tile's come from separate lists and are kept apart.
      const serverGroups = await apiListHeaderButtonGroups()
      const serverTileGroups = await apiListTileHeaderButtonGroups()
      if (cancelled) return
      const localAll = loadLocalHeaderButtonGroups() ?? []
      const headerLocal = localAll.filter((g) => groupTileCard(g) === null)
      const tileLocal = localAll.filter((g) => groupTileCard(g) !== null)
      const pendingGroups = getPendingIds('headerButtonGroup')
      const protectFor = (local: HeaderButtonGroup[]) =>
        pendingGroups.save.has('order') ? new Set([...pendingGroups.save, ...local.map((g) => g.id)]) : pendingGroups.save
      const mergedHeader =
        serverGroups && serverGroups.length > 0
          ? reconcileList(headerLocal, serverGroups, protectFor(headerLocal), pendingGroups.delete, (g) => g.id)
          : null
      const mergedTile = serverTileGroups
        ? reconcileList(tileLocal, serverTileGroups, protectFor(tileLocal), pendingGroups.delete, (g) => g.id)
        : null
      const headerChanged = mergedHeader !== null && mergedHeader.length > 0
      if (headerChanged || mergedTile !== null) {
        const headerPart = headerChanged ? mergedHeader : headerLocal.length > 0 ? headerLocal : [...DEFAULT_HEADER_BUTTON_GROUPS]
        const next = [...headerPart, ...(mergedTile ?? tileLocal)]
        setGroups(next)
        saveLocalHeaderButtonGroups(next)
      }
      setStatus('ready')
    }

    void loadAndProvisionIfNeeded()
    return () => {
      cancelled = true
    }
  }, [reloadTick])

  function commit(next: HeaderButtonConfig[]): void {
    setAll(next)
    saveLocalHeaderButtons(next)
  }

  function commitGroups(next: HeaderButtonGroup[]): void {
    setGroups(next)
    saveLocalHeaderButtonGroups(next)
  }

  /** Undoes a change the server refused for good, against the latest list (not the one the change started from). */
  function rollbackButtons(change: (list: HeaderButtonConfig[]) => HeaderButtonConfig[]): void {
    setAll((prev) => {
      const next = change(prev)
      saveLocalHeaderButtons(next)
      return next
    })
  }

  function rollbackGroups(change: (list: HeaderButtonGroup[]) => HeaderButtonGroup[]): void {
    setGroups((prev) => {
      const next = change(prev)
      saveLocalHeaderButtonGroups(next)
      return next
    })
  }

  /** The sentence a refused write carries, or null when it was not a refusal. */
  function refusalOf(out: { status: string; result: unknown }): string | null {
    if (out.status !== 'rejected') return null
    return isWriteRejection(out.result) ? out.result.rejected : 'The server refused this change. Nothing was saved.'
  }

  /**
   * Queues the server write for a layout. Only real server ids go over the
   * wire: a button or category still carrying a device-made placeholder id
   * (the local defaults) would make the whole call fail, and gets its real
   * place on the next load instead.
   */
  function queueArrange(layout: HeaderButtonLayout, label: string): void {
    if (!supabaseConfigured) return
    const serverLayout = layout
      .filter((entry) => isUuid(entry.groupId))
      .map((entry) => ({ groupId: entry.groupId, buttonIds: entry.buttonIds.filter(isUuid) }))
    void writeThrough({
      action: 'headerButton.arrange',
      entity: 'headerButton',
      recordId: 'order',
      op: 'save',
      args: [serverLayout],
      label,
      coalesce: true,
    }).then((out) => {
      if (out.status !== 'ok') setError('Saved on this device — will sync once you’re back online.')
    })
  }

  /**
   * Normalizes the form's `HeaderButtonNoteFieldInput[]` (which may omit
   * `id`/`options` for a brand-new field) into the full local
   * `HeaderButtonNoteField[]` shape — a locally-generated id for a new field
   * is provisional (the server assigns its own on create/update, reconciled
   * on the next fetch) but lets this optimistic write render immediately,
   * same as every other locally-generated id in this hook (rule 6).
   */
  function normalizeNoteFields(fields: CreateHeaderButtonInput['noteFields']): HeaderButtonNoteField[] {
    return (fields ?? []).map((field) => ({
      id: field.id ?? generateId(),
      fieldKind: field.fieldKind,
      key: field.key ?? null,
      label: field.label,
      options: field.options ?? [],
    }))
  }

  const addButton = useCallback(
    ({ activityName, ...rawInput }: NewHeaderButtonInput, groupId?: string | null): HeaderButtonConfig => {
      const { input, removed } = dedupeHeaderButtonInput(rawInput)
      setNotice(duplicatesRemovedNotice(input.label, removed))
      const id = generateId()
      const tile = input.tileCard ?? null
      const scopeGroups = groups.filter((g) => groupTileCard(g) === tile)
      const maxSortOrder = all.reduce((max, b) => Math.max(max, b.sortOrder), -1)
      const created: HeaderButtonConfig = {
        id,
        category: input.category,
        key: input.key ?? null,
        label: input.label,
        hidden: false,
        sortOrder: maxSortOrder + 1,
        groupId: groupId && scopeGroups.some((g) => g.id === groupId) ? groupId : null,
        tileCard: tile,
        activityId: input.activityId ?? null,
        activityName: activityName ?? null,
        entryMode: input.entryMode ?? 'duration',
        quickLogType: input.quickLogType ?? false,
        quickLogTypeLabel: input.quickLogTypeLabel ?? 'Type',
        noteFields: normalizeNoteFields(input.noteFields),
        dayValueUnit: input.dayValueUnit ?? null,
        dayValueTarget: input.dayValueTarget ?? null,
        noteTypes: input.noteTypes ?? [],
        checklistItems: (input.checklistItems ?? []).map((item, index) => ({
          key: `item_${index}_${id.slice(0, 8)}`,
          label: item.label,
        })),
      }
      commit([...all, created])

      if (supabaseConfigured) {
        // The server files a new button under the first category; once it exists there, put it where it was added.
        const placement =
          created.groupId !== null
            ? layoutFromRows(
                groupHeaderButtons(
                  scopeGroups,
                  partitionHeaderButtons([...all, created].filter((b) => buttonTileCard(b) === tile)).visible,
                ),
              )
            : null

        void writeThrough({
          action: 'headerButton.create',
          entity: 'headerButton',
          recordId: id,
          op: 'save',
          args: [{ ...input, id, checklistItems: created.checklistItems.map((item) => ({ key: item.key, label: item.label })) }],
          label: `Add header button “${created.label}”`,
        }).then((out) => {
          const refused = refusalOf(out)
          if (refused) {
            rollbackButtons((list) => list.filter((b) => b.id !== id))
            setError(refused)
            return
          }
          if (out.status !== 'ok') setError('Saved on this device — will sync once you’re back online.')
          // Sent only after the create: the move needs the button to exist. A queued create is replayed first (oldest first).
          if (placement && out.status !== 'rejected') queueArrange(placement, `Place “${created.label}” in its category`)
        })
      }

      return created
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [all, groups],
  )

  const updateButton = useCallback(
    (rawInput: UpdateHeaderButtonInput & { category: HeaderButtonConfig['category'] }): void => {
      const { input, removed } = dedupeHeaderButtonInput(rawInput)
      setNotice(duplicatesRemovedNotice(input.label, removed))
      const before = all.find((b) => b.id === input.id)
      const next = all.map((button) => {
        if (button.id !== input.id) return button
        return {
          ...button,
          label: input.label,
          quickLogTypeLabel: input.quickLogTypeLabel ?? button.quickLogTypeLabel,
          dayValueTarget: input.dayValueTarget ?? button.dayValueTarget,
          noteFields: input.noteFields ? normalizeNoteFields(input.noteFields) : button.noteFields,
          noteTypes: input.noteTypes ?? button.noteTypes,
          checklistItems: input.checklistItems
            ? input.checklistItems.map((item, index) => ({
                key: item.key ?? `item_${index}_${input.id.slice(0, 8)}_${Date.now()}`,
                label: item.label,
              }))
            : button.checklistItems,
        }
      })
      commit(next)

      if (supabaseConfigured) {
        void writeThrough({
          action: 'headerButton.update',
          entity: 'headerButton',
          recordId: input.id,
          op: 'save',
          args: [input],
          label: `Edit header button “${input.label}”`,
        }).then((out) => {
          const refused = refusalOf(out)
          if (refused) {
            if (before) rollbackButtons((list) => list.map((b) => (b.id === before.id ? before : b)))
            setError(refused)
            return
          }
          if (out.status !== 'ok') setError('Saved on this device — will sync once you’re back online.')
        })
      }
    },
    [all],
  )

  const setHidden = useCallback(
    (id: string, hidden: boolean): void => {
      commit(all.map((button) => (button.id === id ? { ...button, hidden } : button)))
      const label = all.find((button) => button.id === id)?.label ?? 'a button'
      if (supabaseConfigured) {
        void writeThrough({
          action: 'headerButton.setHidden',
          entity: 'headerButton',
          recordId: id,
          op: 'save',
          args: [id, hidden],
          label: `${hidden ? 'Hide' : 'Restore'} header button “${label}”`,
          coalesce: true,
        }).then((out) => {
          if (out.status !== 'ok') setError('Saved on this device — will sync once you’re back online.')
        })
      }
    },
    [all],
  )

  const hideButton = useCallback((id: string) => setHidden(id, true), [setHidden])
  const unhideButton = useCallback((id: string) => setHidden(id, false), [setHidden])

  const deleteButton = useCallback(
    async (id: string): Promise<DeleteHeaderButtonResult> => {
      // A button that never reached the server (device-made id, or no backend) has nothing to check there.
      if (supabaseConfigured && isUuid(id)) {
        const result = await apiDeleteHeaderButton(id)
        if (!result.ok) return result
      }
      commit(all.filter((button) => button.id !== id))
      return { ok: true }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [all],
  )

  const reorder = useCallback(
    (orderedIds: string[]): void => {
      const orderIndex = new Map(orderedIds.map((id, index) => [id, index]))
      const next = all.map((button) =>
        orderIndex.has(button.id) ? { ...button, sortOrder: orderIndex.get(button.id)! } : button,
      )
      commit(next)
      if (supabaseConfigured) {
        void writeThrough({
          action: 'headerButton.reorder',
          entity: 'headerButton',
          recordId: 'order',
          op: 'save',
          args: [orderedIds],
          label: `Reorder header buttons: ${orderedIds.map((id) => all.find((button) => button.id === id)?.label ?? id).join(', ')}`,
          coalesce: true,
        }).then((out) => {
          if (out.status !== 'ok') setError('Saved on this device — will sync once you’re back online.')
        })
      }
    },
    [all],
  )

  const arrange = useCallback(
    (layout: HeaderButtonLayout): void => {
      commit(applyLayout(all, layout))
      queueArrange(layout, 'Rearrange header buttons')
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [all],
  )

  const addGroup = useCallback(
    (name: string, tileCard?: number | null): HeaderButtonGroup => {
      const tile = tileCard ?? null
      const created: HeaderButtonGroup = {
        id: generateId(),
        name: name.trim(),
        sortOrder: groups.filter((g) => groupTileCard(g) === tile).reduce((max, g) => Math.max(max, g.sortOrder), -1) + 1,
        tileCard: tile,
      }
      commitGroups([...groups, created])
      if (supabaseConfigured) {
        void writeThrough({
          action: 'headerButtonGroup.create',
          entity: 'headerButtonGroup',
          recordId: created.id,
          op: 'save',
          args: [created.id, created.name, tile],
          label: `Add category “${created.name}”`,
        }).then((out) => {
          const refused = refusalOf(out)
          if (refused) {
            rollbackGroups((list) => list.filter((g) => g.id !== created.id))
            setError(refused)
            return
          }
          if (out.status !== 'ok') setError('Saved on this device — will sync once you’re back online.')
        })
      }
      return created
    },
    [groups],
  )

  const renameGroup = useCallback(
    (id: string, name: string): void => {
      const trimmed = name.trim()
      const previous = groups.find((g) => g.id === id)?.name
      commitGroups(groups.map((g) => (g.id === id ? { ...g, name: trimmed } : g)))
      if (supabaseConfigured) {
        void writeThrough({
          action: 'headerButtonGroup.rename',
          entity: 'headerButtonGroup',
          recordId: id,
          op: 'save',
          args: [id, trimmed],
          label: `Rename category “${trimmed}”`,
          coalesce: true,
        }).then((out) => {
          const refused = refusalOf(out)
          if (refused) {
            if (previous !== undefined) rollbackGroups((list) => list.map((g) => (g.id === id && g.name === trimmed ? { ...g, name: previous } : g)))
            setError(refused)
            return
          }
          if (out.status !== 'ok') setError('Saved on this device — will sync once you’re back online.')
        })
      }
    },
    [groups],
  )

  const deleteGroup = useCallback(
    (id: string, moveToId?: string): void => {
      const gone = groups.find((g) => g.id === id)
      if (!gone) return
      // Buttons only ever move to a category of the same place (the header, or the same tile).
      const remaining = sortGroups(groups.filter((g) => g.id !== id && groupTileCard(g) === groupTileCard(gone)))
      const target = remaining.find((g) => g.id === moveToId) ?? remaining[0]
      if (!target) return
      const name = groups.find((g) => g.id === id)?.name ?? 'a category'
      commit(reassignGroup(all, id, target.id))
      commitGroups(groups.filter((g) => g.id !== id))
      if (supabaseConfigured) {
        void writeThrough({
          action: 'headerButtonGroup.delete',
          entity: 'headerButtonGroup',
          recordId: id,
          op: 'delete',
          args: [id, target.id],
          label: `Delete category “${name}”`,
        }).then((out) => {
          if (out.status !== 'ok') setError('Saved on this device — will sync once you’re back online.')
        })
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [all, groups],
  )

  const reorderGroups = useCallback(
    (orderedIds: string[]): void => {
      const orderIndex = new Map(orderedIds.map((id, index) => [id, index]))
      commitGroups(groups.map((g) => (orderIndex.has(g.id) ? { ...g, sortOrder: orderIndex.get(g.id)! } : g)))
      if (supabaseConfigured) {
        void writeThrough({
          action: 'headerButtonGroup.reorder',
          entity: 'headerButtonGroup',
          recordId: 'order',
          op: 'save',
          args: [orderedIds.filter(isUuid)],
          label: 'Reorder header categories',
          coalesce: true,
        }).then((out) => {
          if (out.status !== 'ok') setError('Saved on this device — will sync once you’re back online.')
        })
      }
    },
    [groups],
  )

  // A button on a State Tile belongs to that tile, never to the header.
  const { visible: rawVisible, hidden: rawHidden } = partitionHeaderButtons(all.filter((b) => buttonTileCard(b) === null))
  const noteButtons = useMemo(() => all.filter((b) => b.category === 'notes'), [all])

  // An activity-category button is a view of its activity's own note titles
  // (the single source of truth — see `withActivityNotes`), so what the
  // quick-log popover offers always matches the tile route.
  const picker = useOptionalPickerData()
  const rows = picker?.activities.activities
  const setActivityNoteLabels = picker?.activities.setActivityNoteLabels
  const rowFor = useCallback(
    (button: Pick<HeaderButtonConfig, 'activityId' | 'activityName'>) =>
      !rows
        ? null
        : ((button.activityId ? rows.find((r) => r.id === button.activityId) : null) ??
          (button.activityName ? rowForLoggedActivity(rows, button.activityName, []) : null)),
    [rows],
  )
  const visible = useMemo(() => rawVisible.map((b) => withActivityNotes(b, rowFor(b))), [rawVisible, rowFor])
  const hidden = useMemo(() => rawHidden.map((b) => withActivityNotes(b, rowFor(b))), [rawHidden, rowFor])
  const allButtons = useMemo(() => all.map((b) => withActivityNotes(b, rowFor(b))), [all, rowFor])
  const headerGroups = useMemo(() => sortGroups(groups.filter((g) => groupTileCard(g) === null)), [groups])

  const tileBoard = useCallback(
    (card: number): TileBoard => {
      const { visible: v, hidden: h } = partitionHeaderButtons(all.filter((b) => buttonTileCard(b) === card))
      return {
        visible: v.map((b) => withActivityNotes(b, rowFor(b))),
        hidden: h.map((b) => withActivityNotes(b, rowFor(b))),
        groups: sortGroups(groups.filter((g) => groupTileCard(g) === card)),
      }
    },
    [all, groups, rowFor],
  )

  const ensureTileGroup = useCallback(
    (card: number): void => {
      // Wait for the server's answer first, so a tile that already has a category is never given a second one.
      if (status === 'idle' || status === 'loading') return
      if (groups.some((g) => groupTileCard(g) === card)) return
      addGroup('Buttons', card)
    },
    [status, groups, addGroup],
  )

  // Editing a button's note fields edits the ACTIVITY's, so the two can never drift.
  const syncNotesToActivity = useCallback(
    (button: HeaderButtonConfig | undefined, fields: HeaderButtonNoteFieldInput[] | null | undefined) => {
      if (!button || button.category !== 'activity' || !setActivityNoteLabels) return
      // Only a form that carries the text notes may rewrite the activity's titles.
      if (!fields?.some((f) => f.fieldKind === 'text')) return
      const row = rowFor(button)
      if (!row) return
      const next = noteLabelsFromFields(fields)
      const current = withActivityNotes(button, row).noteFields
      const currentLabels = noteLabelsFromFields(current)
      if (next.first === currentLabels.first && next.second === currentLabels.second) return
      setActivityNoteLabels(row.id, next.first, next.second)
    },
    [rowFor, setActivityNoteLabels],
  )
  const addButtonSynced = useCallback(
    (input: NewHeaderButtonInput, groupId?: string | null): HeaderButtonConfig => {
      const created = addButton(input, groupId)
      if (input.noteFields?.some((f) => f.fieldKind === 'text')) syncNotesToActivity(created, input.noteFields)
      return created
    },
    [addButton, syncNotesToActivity],
  )
  const updateButtonSynced = useCallback(
    (input: UpdateHeaderButtonInput & { category: HeaderButtonConfig['category'] }): void => {
      updateButton(input)
      syncNotesToActivity(all.find((b) => b.id === input.id), input.noteFields)
    },
    [updateButton, syncNotesToActivity, all],
  )

  return {
    visible,
    hidden,
    noteButtons,
    allButtons,
    tileBoard,
    ensureTileGroup,
    groups: headerGroups,
    status,
    error,
    clearError: () => setError(null),
    notice,
    addButton: addButtonSynced,
    updateButton: updateButtonSynced,
    hideButton,
    unhideButton,
    deleteButton,
    reorder,
    arrange,
    addGroup,
    renameGroup,
    deleteGroup,
    reorderGroups,
    reload,
  }
}
