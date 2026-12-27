import { useCallback, useMemo, useState, useSyncExternalStore } from 'react'
import { apiConvertActivityToTile, apiConvertTileToActivity, type ConvertResult, type TileDto } from '@/api/tiles'
import { generateId } from '@/domain/scheduling'
import {
  describeActivityCount,
  describeTransferResult,
  makeActivityClipboard,
  type ActivityClipboard,
} from '@/domain/activityClipboard'
import { orderAfterInsert, type TransferMode } from '@/domain/dropTargets'
import { getFrame } from '@/lib/frame'
import { readActivityClipboard, subscribeActivityClipboard, writeActivityClipboard } from '@/lib/clipboardStore'
import { writeStructureClipboard } from '@/lib/structureClipboardStore'
import { supabaseConfigured } from '@/lib/supabaseClient'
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
  clipboard: ActivityClipboard | null
  busy: boolean
  /** The last outcome, for an on-screen status line. */
  message: string | null
  clearMessage: () => void
  /** The activities called `names` in a tile's list. */
  itemsIn: (tileId: string, names: readonly string[]) => TransferItem[]
  /** The activity behind a form tile; null for a list tile. */
  mainTileItem: (tileId: string) => TransferItem | null
  copy: (items: readonly TransferItem[]) => void
  /** Pastes into a tile's list. A form tile becomes a list holding both. */
  paste: (tileId: string) => Promise<void>
  /** Pastes as new form tiles on the main row; `index` is the gap they go into (default: the end). */
  pasteAsMainTiles: (index?: number) => Promise<void>
  send: (items: readonly TransferItem[], targetTileId: string, mode: TransferMode) => Promise<void>
  sendToMainRow: (items: readonly TransferItem[], mode: TransferMode, index?: number) => Promise<void>
  /** New orders after a drag, full lists of ids. */
  reorderTiles: (orderedIds: string[]) => void
  reorderList: (orderedIds: string[]) => void
  /** Shows a line in the status area, e.g. why a shortcut did nothing. */
  say: (message: string) => void
}

function convertProblem(result: ConvertResult): string | null {
  if (result.ok) return null
  if (result.reason === 'not_found') return 'The activity no longer exists.'
  if (result.reason === 'invalid_target') return 'It can’t go there.'
  return 'It couldn’t be saved — try again once you’re online.'
}

/**
 * Copy / paste / move for activities, wherever they sit: in a tile's list or on the main row as a
 * form tile. Copying remembers ids on this device; everything else goes through the server, which
 * also names a copy "Name (n)" when the frame already has that name. A copy takes the activity's
 * forms, never its logged history; a move takes the history along.
 */
export function useActivityTransfer(): UseActivityTransferResult {
  const picker = useOptionalPickerData()
  const clipboard = useSyncExternalStore(subscribeActivityClipboard, readActivityClipboard, () => null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)

  const enabled = supabaseConfigured && picker !== null
  const rows = picker?.activities.activities
  const allTiles = picker?.tiles.tiles
  const tiles = useMemo(() => (allTiles ?? []).filter((t) => !t.hidden).sort((a, b) => a.sortOrder - b.sortOrder), [allTiles])

  const itemsIn = useCallback(
    (tileId: string, names: readonly string[]): TransferItem[] =>
      names.flatMap((name) => {
        const row = rows?.find((r) => r.parentId === null && r.tileId === tileId && r.name === name)
        return row ? [{ id: row.id, name: row.name, mainTileId: null }] : []
      }),
    [rows],
  )

  const mainTileItem = useCallback(
    (tileId: string): TransferItem | null => {
      if (!tiles.some((t) => t.id === tileId && t.direct)) return null
      const row = rows?.find((r) => r.parentId === null && r.tileId === tileId)
      return row ? { id: row.id, name: row.name, mainTileId: tileId } : null
    },
    [rows, tiles],
  )

  const copy = useCallback((items: readonly TransferItem[]): void => {
    const next = makeActivityClipboard(
      getFrame(),
      items.map((item) => item.id),
    )
    if (!next) return
    // One copy at a time: the latest one is what a paste means, wherever it was made.
    writeStructureClipboard(null)
    writeActivityClipboard(next)
    const what = items.length === 1 ? `“${items[0]!.name}”` : describeActivityCount(next.ids.length)
    setMessage(`Copied ${what}. Open a tile, or point at one, and paste.`)
  }, [])

  const tileLabel = (tileId: string): string => tiles.find((t) => t.id === tileId)?.label ?? 'that tile'

  /** Runs one transfer at a time and always ends with the screen showing what the server holds. */
  async function run(work: (data: NonNullable<typeof picker>) => Promise<string | null>, afterReload?: () => void): Promise<void> {
    if (!picker || busy) return
    setBusy(true)
    setMessage(null)
    try {
      const outcome = await work(picker)
      await Promise.all([picker.tiles.reload(), picker.activities.reload(), picker.activityFields.reload()])
      afterReload?.()
      setMessage(outcome)
    } finally {
      setBusy(false)
    }
  }

  async function copyInto(ids: readonly string[], targetTileId: string): Promise<void> {
    if (ids.length === 0) return
    await run(async (data) => {
      const result = await data.activities.copyActivities(ids, targetTileId)
      return describeTransferResult('copied', result.done, ids.length, tileLabel(targetTileId), result.error)
    })
  }

  async function send(items: readonly TransferItem[], targetTileId: string, mode: TransferMode): Promise<void> {
    if (items.length === 0) return
    if (mode === 'copy') {
      await copyInto(
        items.map((item) => item.id),
        targetTileId,
      )
      return
    }
    await run(async (data) => {
      let done = 0
      let error: string | null = null
      for (const item of items) {
        if (item.mainTileId) {
          const result = await apiConvertTileToActivity(item.mainTileId, targetTileId)
          if (result.ok) done += 1
          error = convertProblem(result)
        } else {
          const result = await data.activities.moveActivities([item.id], targetTileId)
          done += result.done
          error = result.error
        }
        if (error) break
      }
      return describeTransferResult('moved', done, items.length, tileLabel(targetTileId), error)
    })
  }

  async function toMainRow(ids: readonly string[], mode: TransferMode, index?: number): Promise<void> {
    if (ids.length === 0) return
    const created: string[] = []
    await run(
      async () => {
        let problem: string | null = null
        for (const id of ids) {
          const tileId = generateId()
          const result = await apiConvertActivityToTile(id, mode === 'copy', tileId)
          problem = convertProblem(result)
          if (problem) break
          created.push(tileId)
        }
        const made = created.length > 0 ? `Made ${describeActivityCount(created.length)} into ${created.length === 1 ? 'a main tile' : 'main tiles'}.` : null
        return [made, problem].filter(Boolean).join(' ')
      },
      () => {
        // The server adds new tiles at the end; put them in the gap they were dropped on.
        if (created.length === 0 || index === undefined || index >= tiles.length) return
        picker?.tiles.reorder(
          orderAfterInsert(
            tiles.map((t) => t.id),
            created,
            index,
          ),
        )
      },
    )
  }

  return {
    enabled,
    tiles,
    clipboard,
    busy,
    message,
    clearMessage: useCallback(() => setMessage(null), []),
    itemsIn,
    mainTileItem,
    copy,
    paste: async (tileId) => {
      if (clipboard) await copyInto(clipboard.ids, tileId)
    },
    pasteAsMainTiles: async (index) => {
      if (clipboard) await toMainRow(clipboard.ids, 'copy', index)
    },
    send,
    reorderTiles: (orderedIds) => picker?.tiles.reorder(orderedIds),
    reorderList: (orderedIds) => picker?.activities.reorder(orderedIds),
    say: setMessage,
    sendToMainRow: (items, mode, index) =>
      toMainRow(
        items.map((item) => item.id),
        mode,
        index,
      ),
  }
}
