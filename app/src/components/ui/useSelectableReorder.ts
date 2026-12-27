import { useEffect, useRef, useState } from 'react'
import type { HeaderButtonLayout } from '@/domain/headerButtons'
import { usePointerReorder, type PointerReorder } from '@/components/ui/usePointerReorder'

/** Put this attribute on every reorderable item: a press on one of ours is handled by that item, anything else clears the selection. */
export const REORDER_ITEM_ATTR = 'data-reorder-item'
/** Something that acts on the selection (a menu): a press on it keeps the selection. */
export const KEEP_SELECTION_ATTR = 'data-keep-selection'

export interface SelectableReorder extends PointerReorder {
  selectedIds: string[]
  selectedIdsRef: { readonly current: string[] }
  isSelected: (id: string) => boolean
  toggleSelected: (id: string) => void
  /** True when the item should wobble: selected, and nothing is mid-drag. */
  wobbles: (id: string) => boolean
}

/**
 * The edit-mode interaction every reorderable surface shares — header buttons,
 * state tiles and activities: tap an item to select it (it wobbles, "I can be
 * moved"), tap more in the same lane to add them, drag any selected item to
 * carry the whole selection. The selection stays through the drag and after
 * the drop, and clears on a press outside the items, on Escape, and when edit
 * mode ends.
 *
 * Dragging works with a finger as well as a mouse; moving an item to another
 * category can also be done by tapping, with the caller's category picker.
 */
export function useSelectableReorder<Drop = never>({
  lanes,
  enabled,
  onCommit,
  resolveDrop,
  onDropAt,
  canCopy,
  onHold,
}: {
  lanes: HeaderButtonLayout
  enabled: boolean
  onCommit: (layout: HeaderButtonLayout, selectedIds: string[]) => void
  /** See `usePointerReorder`: the caller decides what a spot means, and nothing rearranges while dragging. */
  resolveDrop?: (ids: string[], point: { x: number; y: number }, copy: boolean) => Drop | null
  onDropAt?: (ids: string[], drop: Drop | null, copy: boolean) => void
  canCopy?: boolean
  /** Held in place and let go: open the item's menu. */
  onHold?: (id: string) => void
}): SelectableReorder {
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const selectedIdsRef = useRef(selectedIds)
  selectedIdsRef.current = selectedIds
  const lanesRef = useRef(lanes)
  lanesRef.current = lanes

  const laneOf = (id: string) => lanesRef.current.find((lane) => lane.buttonIds.includes(id))?.groupId

  function toggleSelected(id: string) {
    setSelectedIds((current) => {
      if (current.length === 0) return [id]
      // One lane at a time: picking from another lane starts a new selection.
      if (laneOf(current[0]!) !== laneOf(id)) return [id]
      return current.includes(id) ? current.filter((x) => x !== id) : [...current, id]
    })
  }

  const reorder = usePointerReorder({
    lanes,
    enabled,
    selectedIds,
    onCommit: (layout) => onCommit(layout, selectedIdsRef.current),
    onTap: toggleSelected,
    onDragStart: (id) => setSelectedIds([id]),
    resolveDrop,
    onDropAt,
    canCopy,
    onHold,
  })
  const { owns } = reorder

  useEffect(() => {
    if (!enabled) setSelectedIds([])
  }, [enabled])

  const hasSelection = selectedIds.length > 0
  useEffect(() => {
    if (!hasSelection) return
    function onPointerDown(event: PointerEvent) {
      const target = event.target as Element | null
      if (target?.closest(`[${KEEP_SELECTION_ATTR}]`)) return
      // One selection on the screen at a time: a press on another section's item clears this one.
      const item = target?.closest(`[${REORDER_ITEM_ATTR}]`)
      if (item && owns(item)) return
      setSelectedIds([])
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') setSelectedIds([])
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [hasSelection, owns])

  return {
    ...reorder,
    selectedIds,
    selectedIdsRef,
    isSelected: (id) => selectedIds.includes(id),
    toggleSelected,
    wobbles: (id) => selectedIds.includes(id) && reorder.draggingIds.length === 0,
  }
}
