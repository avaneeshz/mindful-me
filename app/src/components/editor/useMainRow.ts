import { useRef, useState } from 'react'
import { rowDropAt, orderAfterInsert, type Box, type Point, type RowDrop } from '@/domain/dropTargets'
import type { TransferPrompt } from '@/components/editor/ActivityTransferUI'
import type { TransferItem, UseActivityTransferResult } from '@/state/useActivityTransfer'

/** Marks a tile on the main row as a place to drop on; its value is the tile's id. */
export const DROP_TILE_ATTR = 'data-drop-tile'

/** Where the items carrying `attribute` are on screen right now. */
export function boxesOf(root: ParentNode | null, attribute: string): Box[] {
  return [...(root?.querySelectorAll<HTMLElement>(`[${attribute}]`) ?? [])].map((el) => {
    const { left, top, right, bottom } = el.getBoundingClientRect()
    return { id: el.getAttribute(attribute) ?? '', left, top, right, bottom }
  })
}

/**
 * The main row as somewhere to drop: onto a tile (the activity joins it) or into a gap (it becomes a
 * form tile there; a form tile just moves). Shared by the everyday row and the one in Edit mode, for
 * drags that start on the row itself and for those that come out of a tile's window.
 */
export function useMainRow(transfer: UseActivityTransferResult) {
  const rowRef = useRef<HTMLDivElement>(null)
  /** What letting go now would do — for highlighting. */
  const [drop, setDrop] = useState<RowDrop | null>(null)
  const [prompt, setPrompt] = useState<TransferPrompt | null>(null)

  /**
   * `ownTileId` is the tile the items come from: dropping back on it does nothing. `canEnter` is false
   * for a list tile, which can only change places.
   */
  function over(point: Point, ownTileId: string | null, canEnter = true): RowDrop | null {
    const found = rowDropAt(point, boxesOf(rowRef.current, DROP_TILE_ATTR), () => canEnter)
    const next = found?.kind === 'into' && found.id === ownTileId ? null : found
    setDrop(next)
    return next
  }

  function reorder(tileIds: readonly string[], index: number): void {
    const order = transfer.tiles.map((t) => t.id)
    const next = orderAfterInsert(order, tileIds, index)
    if (next.join() !== order.join()) transfer.reorderTiles(next)
  }

  /** Let go: asks "move or copy?" where that is a choice. */
  function release(items: TransferItem[], at: RowDrop | null): void {
    setDrop(null)
    if (!at || items.length === 0) return
    if (at.kind === 'into') setPrompt({ kind: 'tile', items, tileId: at.id })
    else if (items.every((item) => item.mainTileId)) {
      reorder(
        items.map((item) => item.mainTileId!),
        at.index,
      )
    } else setPrompt({ kind: 'mainRow', items, index: at.index })
  }

  return { rowRef, drop, clearDrop: () => setDrop(null), over, release, reorder, prompt, setPrompt }
}
