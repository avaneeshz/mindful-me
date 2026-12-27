import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  apiArrangeHeaderButtons,
  apiCreateHeaderButton,
  apiCreateHeaderButtonGroup,
  apiDeleteHeaderButton,
  apiDeleteHeaderButtonGroup,
  apiListHeaderButtonGroups,
  apiListHeaderButtons,
  apiListTileHeaderButtonGroups,
  apiProvisionDefaultHeaderButtons,
  apiRenameHeaderButtonGroup,
  apiReorderHeaderButtonGroups,
  apiReorderHeaderButtons,
  apiSetHeaderButtonHidden,
  apiUpdateHeaderButton,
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
import { generateId } from '@/domain/scheduling'
import { supabaseConfigured } from '@/lib/supabaseClient'
import { useOptionalPickerData } from './PickerDataContext'
import { fromBoolean, fromRejectable, serverWrite } from './serverWrite'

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
  arrange: (layout: HeaderButtonLayout) => Promise<boolean>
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
 * The effective per-user header-button list, read from the server. Every
 * change goes through `serverWrite`: shown at once, kept only if the server
 * confirms it, rolled back with an on-screen notice if not. Nothing is kept
 * on the device. With zero backend configured it is an in-memory preview of
 * `DEFAULT_HEADER_BUTTONS`.
 */
export function useHeaderButtons(): UseHeaderButtonsResult {
  // Signed in, nothing is shown until the server answers: a device copy would be a second, unprotected source of truth.
  const [all, setAll] = useState<HeaderButtonConfig[]>(() => (supabaseConfigured ? [] : [...DEFAULT_HEADER_BUTTONS]))
  const [groups, setGroups] = useState<HeaderButtonGroup[]>(() => [...DEFAULT_HEADER_BUTTON_GROUPS])
  const allRef = useRef(all)
  allRef.current = all
  const groupsRef = useRef(groups)
  groupsRef.current = groups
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
        setError('Could not load your header buttons. Check your connection and reload.')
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
        setError('Could not load your header buttons. Check your connection and reload.')
        return
      }
      setAll(server)

      // Categories are read after the buttons: provisioning creates the first
      // one server-side. The header's and each State Tile's come from separate
      // lists and are kept apart. The header always has at least one.
      const serverGroups = await apiListHeaderButtonGroups()
      const serverTileGroups = await apiListTileHeaderButtonGroups()
      if (cancelled) return
      if (serverGroups === null || serverTileGroups === null) {
        setStatus('error')
        setError('Could not load your header categories. Check your connection and reload.')
        return
      }
      setGroups([...(serverGroups.length > 0 ? serverGroups : DEFAULT_HEADER_BUTTON_GROUPS), ...serverTileGroups])
      setStatus('ready')
    }

    void loadAndProvisionIfNeeded()
    return () => {
      cancelled = true
    }
  }, [reloadTick])

  /** Only real server ids go over the wire: a device-made placeholder id (the no-backend defaults) would make the whole call fail. */
  function serverLayoutOf(layout: HeaderButtonLayout): HeaderButtonLayout {
    return layout
      .filter((entry) => isUuid(entry.groupId))
      .map((entry) => ({ groupId: entry.groupId, buttonIds: entry.buttonIds.filter(isUuid) }))
  }

  /** Puts every button's place (category and order) back to what it was before a change the server didn't confirm. */
  function restorePlaces(before: readonly HeaderButtonConfig[]): () => void {
    const place = new Map(before.map((b) => [b.id, { sortOrder: b.sortOrder, groupId: b.groupId }]))
    return () => setAll((prev) => prev.map((b) => (place.has(b.id) ? { ...b, ...place.get(b.id)! } : b)))
  }

  /**
   * Normalizes the form's `HeaderButtonNoteFieldInput[]` (which may omit
   * `id`/`options` for a brand-new field) into the full local
   * `HeaderButtonNoteField[]` shape — a locally-generated id for a new field
   * is provisional (the server assigns its own on create/update, reconciled
   * on the next fetch) but lets the change render immediately.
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
      const current = allRef.current
      const scopeGroups = groupsRef.current.filter((g) => groupTileCard(g) === tile)
      const maxSortOrder = current.reduce((max, b) => Math.max(max, b.sortOrder), -1)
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
      if (!supabaseConfigured) {
        setAll((prev) => [...prev, created])
        return created
      }

      // The server files a new button under the first category; once it exists there, put it where it was added.
      const placement =
        created.groupId !== null
          ? layoutFromRows(
              groupHeaderButtons(scopeGroups, partitionHeaderButtons([...current, created].filter((b) => buttonTileCard(b) === tile)).visible),
            )
          : null

      void serverWrite({
        failure: `Couldn’t add header button “${created.label}”.`,
        label: `Add header button “${created.label}”`,
        key: `headerButton:${id}`,
        apply: () => setAll((prev) => (prev.some((b) => b.id === id) ? prev : [...prev, created])),
        rollback: () => setAll((prev) => prev.filter((b) => b.id !== id)),
        run: async () =>
          fromRejectable(await apiCreateHeaderButton({ ...input, id, checklistItems: created.checklistItems.map((item) => ({ key: item.key, label: item.label })) })),
        onSuccess: () => {
          if (!placement) return
          void serverWrite({
            failure: `“${created.label}” was added, but couldn’t be moved into its category.`,
            label: `Place “${created.label}” in its category`,
            key: 'headerButton:order',
            // The button exists in the server's first category: show that.
            rollback: reload,
            run: async () => fromBoolean(await apiArrangeHeaderButtons(serverLayoutOf(placement))),
          })
        },
      })
      return created
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  )

  const updateButton = useCallback(
    (rawInput: UpdateHeaderButtonInput & { category: HeaderButtonConfig['category'] }): void => {
      const { input, removed } = dedupeHeaderButtonInput(rawInput)
      setNotice(duplicatesRemovedNotice(input.label, removed))
      const before = allRef.current.find((b) => b.id === input.id)
      if (!before) return
      const after: HeaderButtonConfig = {
        ...before,
        label: input.label,
        quickLogTypeLabel: input.quickLogTypeLabel ?? before.quickLogTypeLabel,
        dayValueTarget: input.dayValueTarget ?? before.dayValueTarget,
        noteFields: input.noteFields ? normalizeNoteFields(input.noteFields) : before.noteFields,
        noteTypes: input.noteTypes ?? before.noteTypes,
        checklistItems: input.checklistItems
          ? input.checklistItems.map((item, index) => ({
              key: item.key ?? `item_${index}_${input.id.slice(0, 8)}_${Date.now()}`,
              label: item.label,
            }))
          : before.checklistItems,
      }
      const apply = () => setAll((prev) => prev.map((b) => (b.id === input.id ? after : b)))
      if (!supabaseConfigured) {
        apply()
        return
      }
      void serverWrite({
        failure: `Couldn’t save header button “${input.label}”.`,
        label: `Edit header button “${input.label}”`,
        key: `headerButton:${input.id}`,
        apply,
        rollback: () => setAll((prev) => prev.map((b) => (b.id === input.id ? before : b))),
        run: async () => fromRejectable(await apiUpdateHeaderButton(input)),
      })
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  )

  const setHidden = useCallback((id: string, hidden: boolean): void => {
    const apply = () => setAll((prev) => prev.map((b) => (b.id === id ? { ...b, hidden } : b)))
    if (!supabaseConfigured) {
      apply()
      return
    }
    const label = allRef.current.find((b) => b.id === id)?.label ?? 'this button'
    void serverWrite({
      failure: `Couldn’t ${hidden ? 'hide' : 'restore'} header button “${label}”.`,
      label: `${hidden ? 'Hide' : 'Restore'} header button “${label}”`,
      key: `headerButton:${id}`,
      apply,
      rollback: () => setAll((prev) => prev.map((b) => (b.id === id ? { ...b, hidden: !hidden } : b))),
      run: async () => fromBoolean(await apiSetHeaderButtonHidden(id, hidden)),
    })
  }, [])

  const hideButton = useCallback((id: string) => setHidden(id, true), [setHidden])
  const unhideButton = useCallback((id: string) => setHidden(id, false), [setHidden])

  const deleteButton = useCallback(async (id: string): Promise<DeleteHeaderButtonResult> => {
    // A button that never reached the server (device-made id, or no backend) has nothing to check there.
    if (supabaseConfigured && isUuid(id)) {
      const result = await apiDeleteHeaderButton(id)
      if (!result.ok) return result
    }
    setAll((prev) => prev.filter((b) => b.id !== id))
    return { ok: true }
  }, [])

  const reorder = useCallback((orderedIds: string[]): void => {
    const orderIndex = new Map(orderedIds.map((id, index) => [id, index]))
    const apply = () => setAll((prev) => prev.map((b) => (orderIndex.has(b.id) ? { ...b, sortOrder: orderIndex.get(b.id)! } : b)))
    if (!supabaseConfigured) {
      apply()
      return
    }
    const before = allRef.current
    void serverWrite({
      failure: 'Couldn’t save the new header button order.',
      label: `Reorder header buttons: ${orderedIds.map((id) => before.find((b) => b.id === id)?.label ?? id).join(', ')}`,
      key: 'headerButton:order',
      apply,
      rollback: restorePlaces(before),
      run: async () => fromBoolean(await apiReorderHeaderButtons(orderedIds)),
    })
  }, [])

  const arrange = useCallback(async (layout: HeaderButtonLayout): Promise<boolean> => {
    const apply = () => setAll((prev) => applyLayout(prev, layout))
    if (!supabaseConfigured) {
      apply()
      return true
    }
    const saved = await serverWrite({
      failure: 'Couldn’t move the header buttons.',
      label: 'Rearrange header buttons',
      key: 'headerButton:order',
      apply,
      rollback: restorePlaces(allRef.current),
      run: async () => fromBoolean(await apiArrangeHeaderButtons(serverLayoutOf(layout))),
    })
    return saved.ok
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const addGroup = useCallback((name: string, tileCard?: number | null): HeaderButtonGroup => {
    const tile = tileCard ?? null
    const created: HeaderButtonGroup = {
      id: generateId(),
      name: name.trim(),
      sortOrder: groupsRef.current.filter((g) => groupTileCard(g) === tile).reduce((max, g) => Math.max(max, g.sortOrder), -1) + 1,
      tileCard: tile,
    }
    if (!supabaseConfigured) {
      setGroups((prev) => [...prev, created])
      return created
    }
    void serverWrite({
      failure: `Couldn’t add category “${created.name}”.`,
      label: `Add category “${created.name}”`,
      key: `headerButtonGroup:${created.id}`,
      apply: () => setGroups((prev) => (prev.some((g) => g.id === created.id) ? prev : [...prev, created])),
      rollback: () => setGroups((prev) => prev.filter((g) => g.id !== created.id)),
      run: async () => fromRejectable(await apiCreateHeaderButtonGroup(created.id, created.name, tile)),
    })
    return created
  }, [])

  const renameGroup = useCallback((id: string, name: string): void => {
    const trimmed = name.trim()
    const apply = () => setGroups((prev) => prev.map((g) => (g.id === id ? { ...g, name: trimmed } : g)))
    if (!supabaseConfigured) {
      apply()
      return
    }
    const previous = groupsRef.current.find((g) => g.id === id)?.name
    void serverWrite({
      failure: `Couldn’t rename category “${previous ?? trimmed}” to “${trimmed}”.`,
      label: `Rename category “${trimmed}”`,
      key: `headerButtonGroup:${id}`,
      apply,
      rollback: () => {
        if (previous !== undefined) setGroups((prev) => prev.map((g) => (g.id === id ? { ...g, name: previous } : g)))
      },
      run: async () => fromRejectable(await apiRenameHeaderButtonGroup(id, trimmed)),
    })
  }, [])

  const deleteGroup = useCallback((id: string, moveToId?: string): void => {
    const groupsBefore = groupsRef.current
    const gone = groupsBefore.find((g) => g.id === id)
    if (!gone) return
    // Buttons only ever move to a category of the same place (the header, or the same tile).
    const remaining = sortGroups(groupsBefore.filter((g) => g.id !== id && groupTileCard(g) === groupTileCard(gone)))
    const target = remaining.find((g) => g.id === moveToId) ?? remaining[0]
    if (!target) return
    const apply = () => {
      setAll((prev) => reassignGroup(prev, id, target.id))
      setGroups((prev) => prev.filter((g) => g.id !== id))
    }
    if (!supabaseConfigured) {
      apply()
      return
    }
    const restoreButtons = restorePlaces(allRef.current)
    void serverWrite({
      failure: `Couldn’t delete category “${gone.name}”.`,
      label: `Delete category “${gone.name}”`,
      key: `headerButtonGroup:${id}`,
      apply,
      rollback: () => {
        restoreButtons()
        setGroups((prev) => (prev.some((g) => g.id === id) ? prev : [...prev, gone]))
      },
      run: async () => fromBoolean(await apiDeleteHeaderButtonGroup(id, target.id)),
    })
  }, [])

  const reorderGroups = useCallback((orderedIds: string[]): void => {
    const orderIndex = new Map(orderedIds.map((id, index) => [id, index]))
    const apply = () => setGroups((prev) => prev.map((g) => (orderIndex.has(g.id) ? { ...g, sortOrder: orderIndex.get(g.id)! } : g)))
    if (!supabaseConfigured) {
      apply()
      return
    }
    const previousOrder = new Map(groupsRef.current.map((g) => [g.id, g.sortOrder]))
    void serverWrite({
      failure: 'Couldn’t save the new category order.',
      label: 'Reorder header categories',
      key: 'headerButtonGroup:order',
      apply,
      rollback: () => setGroups((prev) => prev.map((g) => (previousOrder.has(g.id) ? { ...g, sortOrder: previousOrder.get(g.id)! } : g))),
      run: async () => fromBoolean(await apiReorderHeaderButtonGroups(orderedIds.filter(isUuid))),
    })
  }, [])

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
