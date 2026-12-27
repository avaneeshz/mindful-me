import { useMemo, useState, useSyncExternalStore } from 'react'
import { apiDeleteActivity, apiMoveActivity, apiMoveSubtype } from '@/api/activityHierarchy'
import {
  apiConvertActivityToTile,
  apiConvertTileToActivity,
  apiDeleteTile,
  apiRestoreFormTile,
  apiSetTileColor,
  apiUpdateTile,
  type ConvertResult,
  type TileDto,
} from '@/api/tiles'
import { generateId } from '@/domain/scheduling'
import { makeActivityClipboard, type ActivityClipboard } from '@/domain/activityClipboard'
import { orderAfterInsert, type TransferMode } from '@/domain/dropTargets'
import { isInsideItself, isSamePlace, placeOf, rowsIn, type ActivityPlace, type ActivityRow } from '@/domain/pickerHierarchy'
import { countOf, describeCopied, describeItems, describeTransfer, type TransferNoun, type TransferVerb } from '@/domain/transferWords'
import { getFrame } from '@/lib/frame'
import { readActivityClipboard, subscribeActivityClipboard, writeActivityClipboard } from '@/lib/clipboardStore'
import { writeStructureClipboard } from '@/lib/structureClipboardStore'
import { supabaseConfigured } from '@/lib/supabaseClient'
import { showNotice } from '@/state/actionNotice'
import { useOptionalPickerData } from '@/state/PickerDataContext'

/** One activity on its way somewhere: from a tile's list, or the one behind a form tile. */
export interface TransferItem {
  id: string
  name: string
  /** The form tile it is on the main row, if it is one: moving it elsewhere takes that tile away. */
  mainTileId: string | null
}

export interface UseActivityTransferResult {
  /** False without a backend or outside the picker data provider — copying and moving are server-side. */
  enabled: boolean
  /** Visible tiles of this frame, in order. */
  tiles: readonly TileDto[]
  /** Every activity and subtype of this frame. */
  rows: readonly ActivityRow[]
  clipboard: ActivityClipboard | null
  /** What a paste brings: "1 activity", "2 subtypes". Null when nothing is copied. */
  pasting: string | null
  /** The word for these: "subtype" when they all are. */
  nounFor: (ids: readonly string[]) => TransferNoun
  busy: boolean
  /** The activity behind a form tile; null for a list tile. */
  mainTileItem: (tileId: string) => TransferItem | null
  copy: (items: readonly TransferItem[]) => void
  /** Pastes into a tile's list (a form tile becomes a list holding both), or into an activity as subtypes. */
  paste: (place: ActivityPlace) => Promise<void>
  /** Pastes as new form tiles on the main row; `index` is the gap they go into (default: the end). */
  pasteAsMainTiles: (index?: number) => Promise<void>
  /** Copies go anywhere; a move takes an activity to a tile, and a subtype to an activity or out to a tile. */
  send: (items: readonly TransferItem[], place: ActivityPlace, mode: TransferMode) => Promise<void>
  sendToMainRow: (items: readonly TransferItem[], mode: TransferMode, index?: number) => Promise<void>
  /** New orders after a drag: the full list of ids, and the names of what was moved. */
  reorderTiles: (orderedIds: string[], moved: readonly string[]) => Promise<void>
  reorderList: (orderedIds: string[], moved: readonly string[]) => Promise<void>
}

const UNREACHABLE = 'That couldn’t be undone. Check your connection.'
const LOGGED = 'It has been logged since, so it stays.'
const INSIDE_ITSELF = 'An activity can’t go inside itself.'
const NO_ROWS: readonly ActivityRow[] = []

function convertProblem(result: ConvertResult): string | null {
  if (result.ok) return null
  if (result.reason === 'not_found') return 'The activity no longer exists.'
  if (result.reason === 'invalid_target') return 'It can’t go there.'
  return 'It couldn’t be saved — try again once you’re online.'
}

/** One thing to put back. Resolves with a sentence when it can't be. */
type UndoStep = () => Promise<string | null>
const step = (work: () => Promise<{ ok: boolean }>): UndoStep => async () => ((await work()).ok ? null : UNREACHABLE)
const removal = (work: () => Promise<{ ok: true } | { ok: false; reason: string }>): UndoStep => async () => {
  const result = await work()
  return result.ok ? null : result.reason === 'has_history' ? LOGGED : UNREACHABLE
}

/**
 * Copy / paste / move for activities, wherever they sit: in a tile's list or on the main row as a
 * form tile. Copying remembers ids on this device; everything else goes through the server, which
 * also names a copy "Name (n)" when the frame already has that name. A copy takes the activity's
 * forms, never its logged history; a move takes the history along. Every outcome is one `showNotice`
 * with Undo.
 */
export function useActivityTransfer(): UseActivityTransferResult {
  const picker = useOptionalPickerData()
  const clipboard = useSyncExternalStore(subscribeActivityClipboard, readActivityClipboard, () => null)
  const [busy, setBusy] = useState(false)

  const enabled = supabaseConfigured && picker !== null
  const rows = picker?.activities.activities ?? NO_ROWS
  const allTiles = picker?.tiles.tiles
  const tiles = useMemo(() => (allTiles ?? []).filter((t) => !t.hidden).sort((a, b) => a.sortOrder - b.sortOrder), [allTiles])

  const tileOf = (tileId: string) => tiles.find((t) => t.id === tileId)
  const labelOf = (tileId: string): string => tileOf(tileId)?.label ?? 'that tile'
  const rowOf = (id: string) => rows.find((r) => r.id === id)
  const nameOf = (id: string) => rowOf(id)?.name
  const nameOfPlace = (place: ActivityPlace): string => ('tileId' in place ? labelOf(place.tileId) : (nameOf(place.parentId) ?? 'that activity'))
  const placeOfId = (id: string): ActivityPlace | null => {
    const row = rowOf(id)
    return row ? placeOf(row) : null
  }
  const nounFor = (ids: readonly string[]): TransferNoun => (ids.length > 0 && ids.every((id) => rowOf(id)?.parentId) ? 'subtype' : 'activity')
  const tileOrder = tiles.map((t) => t.id)
  const orderIn = (place: ActivityPlace) => rowsIn(rows, place).map((r) => r.id)

  function mainTileItem(tileId: string): TransferItem | null {
    if (!tileOf(tileId)?.direct) return null
    const row = rowsIn(rows, { tileId })[0]
    return row ? { id: row.id, name: row.name, mainTileId: tileId } : null
  }

  function copy(items: readonly TransferItem[]): void {
    const next = makeActivityClipboard(
      getFrame(),
      items.map((item) => item.id),
    )
    if (!next) return
    // One copy at a time: the latest one is what a paste means, wherever it was made.
    writeStructureClipboard(null)
    writeActivityClipboard(next)
    showNotice(
      describeCopied(
        items.map((item) => item.name),
        nounFor(next.ids),
      ),
    )
  }

  const reload = async (): Promise<void> => {
    if (picker) await Promise.all([picker.tiles.reload(), picker.activities.reload(), picker.activityFields.reload()])
  }

  /** Runs one transfer at a time and always ends with the screen showing what the server holds. */
  async function run(work: (undo: UndoStep[]) => Promise<{ text: string; after?: () => void }>): Promise<void> {
    if (!picker || busy) return
    setBusy(true)
    const undo: UndoStep[] = []
    try {
      const { text, after } = await work(undo)
      await reload()
      after?.()
      showNotice(
        text,
        undo.length === 0
          ? undefined
          : async () => {
              // Last change first. One that can't be put back doesn't stop the others.
              const problems = new Set<string>()
              for (const back of [...undo].reverse()) {
                const problem = await back()
                if (problem) problems.add(problem)
              }
              await reload()
              return problems.size > 0 ? [...problems].join(' ') : null
            },
      )
    } finally {
      setBusy(false)
    }
  }

  /** Undo of "the form tile became a list". Added first, so it runs after everything has left the tile again. */
  function restoreForm(undo: UndoStep[], place: ActivityPlace): void {
    const tile = 'tileId' in place ? tileOf(place.tileId) : undefined
    if (!tile?.direct) return
    undo.push(async () => ((await apiRestoreFormTile(tile.id)) ? null : `${tile.label} still opens a list.`))
  }

  async function copyInto(ids: readonly string[], place: ActivityPlace, verb: TransferVerb): Promise<void> {
    if (ids.length === 0) return
    if (ids.some((id) => isInsideItself(rows, id, place))) {
      showNotice(INSIDE_ITSELF)
      return
    }
    await run(async (undo) => {
      const { created, error } = await picker!.activities.copyActivities(ids, place)
      if (created.length > 0) restoreForm(undo, place)
      undo.push(...created.map((id) => removal(() => apiDeleteActivity(id))))
      return { text: describeTransfer(verb, ids.map(nameOf), nounFor(ids), nameOfPlace(place), created.length, error) }
    })
  }

  async function send(items: readonly TransferItem[], place: ActivityPlace, mode: TransferMode): Promise<void> {
    if (items.length === 0) return
    if (mode === 'copy') {
      await copyInto(
        items.map((item) => item.id),
        place,
        'Copied',
      )
      return
    }
    if (items.some((item) => isInsideItself(rows, item.id, place))) {
      showNotice(INSIDE_ITSELF)
      return
    }
    await run(async (undo) => {
      let done = 0
      let error: string | null = null
      // Added first, so they run last: the form tile, then the orders things had.
      restoreForm(undo, place)
      if (items.some((item) => item.mainTileId)) undo.push(step(async () => ({ ok: await picker!.tiles.reorder(tileOrder) })))
      const sources: ActivityPlace[] = []
      for (const item of items) {
        const from = item.mainTileId ? null : placeOfId(item.id)
        if (from && !sources.some((other) => isSamePlace(other, from))) sources.push(from)
      }
      for (const source of sources) undo.push(step(async () => ({ ok: await picker!.activities.reorder(orderIn(source)) })))
      const waiting = undo.length
      for (const item of items) {
        if (item.mainTileId && 'tileId' in place) {
          const tile = tileOf(item.mainTileId)
          const result = await apiConvertTileToActivity(item.mainTileId, place.tileId)
          error = convertProblem(result)
          if (!error && tile) {
            undo.push(async () => {
              // The tile itself is gone: it is made again, with the same id, name, icon and colour.
              const made = await apiConvertActivityToTile(item.id, false, tile.id)
              if (!made.ok) return UNREACHABLE
              const named = await apiUpdateTile(tile.id, tile.label, tile.iconKey)
              const coloured = await apiSetTileColor(tile.id, tile.color ?? null)
              return named === true && coloured ? null : 'The tile is back, but its name, icon or colour may differ.'
            })
          }
        } else {
          const from = placeOfId(item.id)
          const result = await picker!.activities.moveActivities([item.id], place)
          error = result.error
          if (!error && from) undo.push('tileId' in from ? step(() => apiMoveActivity(item.id, from.tileId)) : removal(() => apiMoveSubtype(item.id, from)))
        }
        if (error) break
        done += 1
      }
      if (undo.length === waiting) undo.length = 0
      return {
        text: describeTransfer(
          'Moved',
          items.map((item) => item.name),
          nounFor(items.map((item) => item.id)),
          nameOfPlace(place),
          done,
          error,
        ),
      }
    })
  }

  async function toMainRow(ids: readonly string[], verb: TransferVerb, index?: number): Promise<void> {
    if (ids.length === 0) return
    const isCopy = verb !== 'Moved'
    await run(async (undo) => {
      const created: string[] = []
      let problem: string | null = null
      for (const id of ids) {
        const from = placeOfId(id)
        const order = from ? orderIn(from) : []
        const tileId = generateId()
        const result = await apiConvertActivityToTile(id, isCopy, tileId)
        problem = convertProblem(result)
        if (problem) break
        created.push(tileId)
        if (isCopy) undo.push(removal(() => apiDeleteTile(tileId)))
        else if (from) {
          undo.push(async () => {
            if ('tileId' in from) {
              const back = await apiConvertTileToActivity(tileId, from.tileId)
              if (!back.ok) return UNREACHABLE
            } else {
              const back = await apiMoveSubtype(id, from)
              if (!back.ok) return back.reason === 'has_history' ? LOGGED : UNREACHABLE
              // The tile was made for it, and is empty again.
              if (!(await apiDeleteTile(tileId)).ok) return UNREACHABLE
            }
            // Its old place in the list, once the others that left with it are back too.
            const known = order.filter((other) => other === id || !ids.includes(other) || ids.indexOf(other) > ids.indexOf(id))
            return (await picker!.activities.reorder(known)) ? null : UNREACHABLE
          })
        }
      }
      return {
        text: describeTransfer(verb, ids.map(nameOf), nounFor(ids), 'the main row', created.length, problem),
        after: () => {
          // The server adds new tiles at the end; put them in the gap they were dropped on.
          if (created.length === 0 || index === undefined || index >= tileOrder.length) return
          void picker!.tiles.reorder(orderAfterInsert(tileOrder, created, index))
        },
      }
    })
  }

  /** A change of order only: shown at once, and undone by the order it had. */
  async function reorder(save: (ids: string[]) => Promise<boolean>, before: string[], next: string[], moved: readonly string[], noun: TransferNoun): Promise<void> {
    if (next.join() === before.join() || !(await save(next))) return
    showNotice(`Moved ${describeItems(moved, noun)}.`, step(async () => ({ ok: await save(before) })))
  }

  return {
    enabled,
    tiles,
    rows,
    clipboard,
    pasting: clipboard ? countOf(clipboard.ids.length, nounFor(clipboard.ids)) : null,
    nounFor,
    busy,
    mainTileItem,
    copy,
    paste: async (place) => {
      if (clipboard) await copyInto(clipboard.ids, place, 'Pasted')
    },
    pasteAsMainTiles: async (index) => {
      if (clipboard) await toMainRow(clipboard.ids, 'Pasted', index)
    },
    send,
    sendToMainRow: (items, mode, index) =>
      toMainRow(
        items.map((item) => item.id),
        mode === 'copy' ? 'Copied' : 'Moved',
        index,
      ),
    reorderTiles: async (next, moved) => {
      if (picker) await reorder(picker.tiles.reorder, tileOrder, next, moved, 'tile')
    },
    reorderList: async (next, moved) => {
      if (!picker || next.length === 0) return
      const place = placeOfId(next[0]!)
      if (!place) return
      const before = orderIn(place).filter((id) => next.includes(id))
      await reorder(picker.activities.reorder, before, next, moved, nounFor(next))
    },
  }
}
