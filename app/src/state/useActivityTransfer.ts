import { useCallback, useState, useSyncExternalStore } from 'react'
import type { TileDto } from '@/api/tiles'
import {
  describeActivityCount,
  describeTransferResult,
  makeActivityClipboard,
  type ActivityClipboard,
} from '@/domain/activityClipboard'
import { getFrame } from '@/lib/frame'
import { readActivityClipboard, subscribeActivityClipboard, writeActivityClipboard } from '@/lib/clipboardStore'
import { supabaseConfigured } from '@/lib/supabaseClient'
import { useOptionalPickerData } from '@/state/PickerDataContext'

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
  /** The id of the top-level activity called `name` in `tileId`, if there is one. */
  activityId: (tileId: string, name: string) => string | null
  copy: (tileId: string, names: readonly string[]) => void
  paste: (tileId: string) => Promise<void>
  copyTo: (tileId: string, names: readonly string[], targetTileId: string) => Promise<void>
  moveTo: (tileId: string, names: readonly string[], targetTileId: string) => Promise<void>
}

/**
 * Copy / paste / move for the activities in a tile's list. Copying remembers ids on this device;
 * pasting and moving go through the server (`copy_activity` / `move_activity`), which also names a
 * copy "Name (n)" when the tile's frame already has that name. A copy takes the activity's forms,
 * never its logged history; a move takes the history along.
 */
export function useActivityTransfer(): UseActivityTransferResult {
  const picker = useOptionalPickerData()
  const clipboard = useSyncExternalStore(subscribeActivityClipboard, readActivityClipboard, () => null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)

  const enabled = supabaseConfigured && picker !== null
  const rows = picker?.activities.activities
  const tiles = (picker?.tiles.tiles ?? []).filter((t) => !t.hidden).sort((a, b) => a.sortOrder - b.sortOrder)

  const activityId = useCallback(
    (tileId: string, name: string): string | null =>
      rows?.find((r) => r.parentId === null && r.tileId === tileId && r.name === name)?.id ?? null,
    [rows],
  )

  const idsFor = useCallback(
    (tileId: string, names: readonly string[]): string[] =>
      names.flatMap((name) => activityId(tileId, name) ?? []),
    [activityId],
  )

  const tileLabel = useCallback(
    (tileId: string): string => tiles.find((t) => t.id === tileId)?.label ?? 'that tile',
    [tiles],
  )

  const reloadFields = picker?.activityFields.reload

  const copy = useCallback(
    (tileId: string, names: readonly string[]): void => {
      const next = makeActivityClipboard(getFrame(), idsFor(tileId, names))
      if (!next) return
      writeActivityClipboard(next)
      setMessage(`Copied ${describeActivityCount(next.ids.length)}. Open a tile and paste.`)
    },
    [idsFor],
  )

  const run = useCallback(
    async (
      verb: 'copied' | 'moved',
      ids: readonly string[],
      targetTileId: string,
      action: (ids: readonly string[], tileId: string) => Promise<{ done: number; error: string | null }>,
    ): Promise<void> => {
      if (!picker || ids.length === 0) return
      setBusy(true)
      setMessage(null)
      try {
        const result = await action(ids, targetTileId)
        if (result.done > 0 && reloadFields) await reloadFields()
        setMessage(describeTransferResult(verb, result.done, ids.length, tileLabel(targetTileId), result.error))
      } finally {
        setBusy(false)
      }
    },
    [picker, reloadFields, tileLabel],
  )

  const paste = useCallback(
    async (tileId: string): Promise<void> => {
      if (!clipboard || !picker) return
      await run('copied', clipboard.ids, tileId, picker.activities.copyActivities)
    },
    [clipboard, picker, run],
  )

  const copyTo = useCallback(
    async (tileId: string, names: readonly string[], targetTileId: string): Promise<void> => {
      if (!picker) return
      await run('copied', idsFor(tileId, names), targetTileId, picker.activities.copyActivities)
    },
    [idsFor, picker, run],
  )

  const moveTo = useCallback(
    async (tileId: string, names: readonly string[], targetTileId: string): Promise<void> => {
      if (!picker) return
      await run('moved', idsFor(tileId, names), targetTileId, picker.activities.moveActivities)
    },
    [idsFor, picker, run],
  )

  return {
    enabled,
    tiles,
    clipboard,
    busy,
    message,
    clearMessage: () => setMessage(null),
    activityId,
    copy,
    paste,
    copyTo,
    moveTo,
  }
}
