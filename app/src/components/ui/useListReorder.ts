import { useMemo, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react'
import { moveId } from '@/domain/headerButtons'
import { usePointerReorder } from '@/components/ui/usePointerReorder'

const LANE = 'list'

export interface ListReorder {
  /** The order to render: the live preview while dragging, `ids` otherwise. */
  order: string[]
  draggingId: string | null
  /** Spread on each row: it is what moves, and what the others are measured against. */
  rowProps: (id: string) => {
    ref: (el: HTMLElement | null) => void
    style: CSSProperties
    'data-dragging'?: ''
  }
  /** Spread on the row's drag handle: a press there picks the row up; arrow keys move it one step. */
  handleProps: (id: string) => {
    onPointerDown: (event: PointerEvent<HTMLElement>) => void
    onKeyDown: (event: KeyboardEvent<HTMLElement>) => void
    style: CSSProperties
  }
}

/**
 * Drag-to-reorder for one plain list (fields, options, subtypes, categories):
 * press the row's handle and drag — mouse on a PC, finger on a phone or iPad.
 * Only the handle starts a drag, so the rest of the row keeps scrolling and
 * its own buttons and fields keep working. The same pointer engine as the
 * tiles and header buttons (`usePointerReorder`), with one lane.
 *
 * The handle is also a keyboard control: with it focused, the arrow keys move
 * the row one place, so reordering never depends on a pointer.
 */
export function useListReorder({
  ids,
  enabled = true,
  onReorder,
}: {
  ids: readonly string[]
  enabled?: boolean
  onReorder: (orderedIds: string[]) => void
}): ListReorder {
  const key = ids.join('\u0000')
  // Keyed on content, not identity: callers pass a fresh array each render.
  const lanes = useMemo(() => [{ groupId: LANE, buttonIds: [...ids] }], [key])
  const reorder = usePointerReorder({
    lanes,
    enabled,
    onCommit: (layout) => onReorder(layout[0]?.buttonIds ?? [...ids]),
  })

  return {
    order: reorder.lanes[0]?.buttonIds ?? [...ids],
    draggingId: reorder.draggingId,
    rowProps: (id) => {
      const { ref, style, ...rest } = reorder.itemProps(id)
      return { ref, style: { transform: style.transform, zIndex: style.zIndex, position: 'relative' }, ...rest }
    },
    handleProps: (id) => {
      const { onPointerDown, style } = reorder.itemProps(id)
      return {
        onPointerDown: (event) => {
          // No text selection while dragging (it also skips the mouse-down focus ring on a press).
          if (enabled && event.button === 0) event.preventDefault()
          onPointerDown(event)
        },
        onKeyDown: (event) => {
          if (!enabled) return
          const back = event.key === 'ArrowUp' || event.key === 'ArrowLeft'
          const forward = event.key === 'ArrowDown' || event.key === 'ArrowRight'
          if (!back && !forward) return
          event.preventDefault()
          const from = ids.indexOf(id)
          const to = from + (back ? -1 : 1)
          if (from === -1 || to < 0 || to >= ids.length) return
          onReorder(moveId(ids, id, to))
        },
        style: enabled ? { touchAction: style.touchAction, cursor: style.cursor } : {},
      }
    },
  }
}
