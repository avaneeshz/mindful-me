import { useCallback, useEffect, useRef, useState, type CSSProperties, type MouseEvent, type PointerEvent } from 'react'
import { layoutAfterMoveMany, layoutsEqual, type HeaderButtonLayout } from '@/domain/headerButtons'

/** Movement (px) before a press becomes a drag. Below it, the press is a tap. */
const DRAG_THRESHOLD = 6
/** How long a press must rest on something before letting go opens its menu. */
export const HOLD_MS = 400

interface DragState {
  id: string
  /** Everything that moves with this press: the whole selection when the pressed button is part of a multi-selection, else just the button. */
  ids: string[]
  pointerId: number
  startX: number
  startY: number
  /** Pointer offset inside the item at grab time, so it doesn't jump under the finger. */
  grabX: number
  grabY: number
  dragging: boolean
  /** The press has lasted `HOLD_MS` without moving: letting go opens the item's menu. */
  held: boolean
  touch: boolean
  /** Where the pointer was last, for when only a key changes. */
  x: number
  y: number
  /** Ctrl (Option on a Mac) is down: letting go copies instead of moving. */
  copy: boolean
}

/** Where the floating "stack" of a multi-drag is: the pointer, and where inside the pressed button it grabbed. */
export interface DragGhost {
  ids: string[]
  primaryId: string
  x: number
  y: number
  grabX: number
  grabY: number
  /** Letting go now copies. */
  copy: boolean
}

export interface PointerReorder {
  /** The layout to render: the live preview while dragging, `lanes` otherwise. */
  lanes: HeaderButtonLayout
  /** The one button being dragged; null while a multi-selection is being dragged (see `draggingIds`). */
  draggingId: string | null
  /** Every button being dragged right now (empty when nothing is). */
  draggingIds: string[]
  /** The floating stack that follows the pointer: while MORE THAN ONE button is dragged, and always with `resolveDrop`. */
  ghost: DragGhost | null
  /** True when this element is one of the items. */
  owns: (el: Element) => boolean
  itemProps: (id: string) => {
    ref: (el: HTMLElement | null) => void
    onPointerDown: (event: PointerEvent<HTMLElement>) => void
    onClickCapture: (event: MouseEvent<HTMLElement>) => void
    style: CSSProperties
    'data-dragging'?: ''
  }
  /** Ref callback for a lane's container, so an empty (or gap-between-items) spot still accepts a drop. */
  laneRef: (laneId: string) => (el: HTMLElement | null) => void
}

/**
 * Drag-to-reorder across several wrapping rows ("lanes") of items, driven by
 * Pointer Events so the same code handles a mouse on a PC and a finger on an
 * iPad. An item dropped on another item takes its slot, in whichever lane that
 * item is in; dropped on an empty part of a lane it goes to that lane's end.
 * A press that never moves past `DRAG_THRESHOLD` is reported as a tap
 * (`onTap`) instead. Presses that start on an element marked
 * `data-reorder-ignore` (the edit / delete controls) are left alone.
 *
 * Several buttons can travel together: pressing and dragging a button that is
 * in `selectedIds` (when more than one is selected) moves the whole selection,
 * keeping their order, and they land side by side. Pressing and dragging a
 * button that is NOT selected selects just it first (`onDragStart`).
 *
 * With `resolveDrop` + `onDropAt` the caller decides what the spot under the pointer means (onto a
 * tile, into a gap…). Nothing is rearranged while dragging; a floating card follows the pointer and
 * `onDropAt` gets the last answer on release. Holding Ctrl (Option on a Mac) makes it a copy
 * (`canCopy`); pressing or letting go of the key mid-drag counts at once.
 *
 * `onHold` is a press held in place and let go: the caller opens the item's menu.
 *
 * Presses that start on a drag handle inside an item (see `useListReorder`)
 * work the same way: the item, not the handle, is what moves.
 */
export function usePointerReorder<Drop = never>({
  lanes,
  enabled,
  selectedIds = [],
  onCommit,
  onTap,
  onDragStart,
  resolveDrop,
  onDropAt,
  canCopy = false,
  onHold,
}: {
  lanes: HeaderButtonLayout
  enabled: boolean
  selectedIds?: readonly string[]
  onCommit: (lanes: HeaderButtonLayout) => void
  onTap?: (id: string) => void
  /** A drag begins on a button that wasn't selected: the caller makes it the selection. */
  onDragStart?: (id: string) => void
  /** What dropping `ids` at this point would do; null for "nothing here". Called on every move and key change. */
  resolveDrop?: (ids: string[], point: { x: number; y: number }, copy: boolean) => Drop | null
  /** Released where `resolveDrop` gave an answer. Called with null when the drag ends anywhere else. */
  onDropAt?: (ids: string[], drop: Drop | null, copy: boolean) => void
  /** Ctrl / Option while dragging copies. Off: the key means nothing. */
  canCopy?: boolean
  onHold?: (id: string) => void
}): PointerReorder {
  const [preview, setPreview] = useState<HeaderButtonLayout | null>(null)
  const [drag, setDrag] = useState<{ id: string; x: number; y: number } | null>(null)
  const [ghost, setGhost] = useState<DragGhost | null>(null)
  const [draggingIds, setDraggingIds] = useState<string[]>([])
  const selectedRef = useRef(selectedIds)
  selectedRef.current = selectedIds
  const onDragStartRef = useRef(onDragStart)
  onDragStartRef.current = onDragStart
  const callbacks = useRef({ resolveDrop, onDropAt, onHold, canCopy })
  callbacks.current = { resolveDrop, onDropAt, onHold, canCopy }
  const dropRef = useRef<Drop | null>(null)
  const holdTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  // The click the browser sends after a drag or a hold is part of that gesture, not a tap on the item.
  const swallowClickUntil = useRef(0)
  const stateRef = useRef<DragState | null>(null)
  const nodes = useRef(new Map<string, HTMLElement>())
  const laneNodes = useRef(new Map<string, HTMLElement>())
  const previewRef = useRef<HeaderButtonLayout | null>(null)
  previewRef.current = preview
  const dragRef = useRef(drag)
  dragRef.current = drag
  const lanesRef = useRef(lanes)
  lanesRef.current = lanes

  const finish = useCallback(
    (commit: boolean) => {
      const s = stateRef.current
      stateRef.current = null
      if (holdTimer.current) clearTimeout(holdTimer.current)
      holdTimer.current = null
      const drop = dropRef.current
      dropRef.current = null
      const finalLayout = previewRef.current
      setPreview(null)
      setDrag(null)
      setGhost(null)
      setDraggingIds([])
      if (!s) return
      if (!s.dragging) {
        if (!commit) return
        if (s.held && callbacks.current.onHold) {
          swallowClickUntil.current = Date.now() + 500
          callbacks.current.onHold(s.id)
        } else onTap?.(s.id)
        return
      }
      swallowClickUntil.current = Date.now() + 500
      if (callbacks.current.resolveDrop) {
        callbacks.current.onDropAt?.(s.ids, commit ? drop : null, s.copy)
        return
      }
      if (commit && finalLayout && !layoutsEqual(finalLayout, lanesRef.current)) onCommit(finalLayout)
    },
    [onCommit, onTap],
  )

  useEffect(
    () => () => {
      if (holdTimer.current) clearTimeout(holdTimer.current)
    },
    [],
  )

  useEffect(() => {
    if (!enabled) {
      stateRef.current = null
      dropRef.current = null
      if (holdTimer.current) clearTimeout(holdTimer.current)
      setPreview(null)
      setDrag(null)
      setGhost(null)
      setDraggingIds([])
    }
  }, [enabled])

  useEffect(() => {
    /** Asks what the spot under the pointer means now, and moves the floating card there. */
    function aim(s: DragState) {
      dropRef.current = callbacks.current.resolveDrop?.(s.ids, { x: s.x, y: s.y }, s.copy) ?? null
      setGhost({ ids: s.ids, primaryId: s.id, x: s.x, y: s.y, grabX: s.grabX, grabY: s.grabY, copy: s.copy })
    }
    function onMove(event: globalThis.PointerEvent) {
      const s = stateRef.current
      if (!s || event.pointerId !== s.pointerId) return
      const dx = event.clientX - s.startX
      const dy = event.clientY - s.startY
      if (!s.dragging) {
        if (Math.hypot(dx, dy) < DRAG_THRESHOLD) return
        if (holdTimer.current) clearTimeout(holdTimer.current)
        s.dragging = true
        // The whole selection travels if the pressed button is part of a multi-selection;
        // otherwise only this button, and it becomes the selection.
        const selection = selectedRef.current
        if (selection.length > 1 && selection.includes(s.id)) {
          s.ids = [...selection]
        } else {
          s.ids = [s.id]
          if (!selection.includes(s.id) || selection.length !== 1) onDragStartRef.current?.(s.id)
        }
        setDraggingIds(s.ids)
        setPreview(lanesRef.current)
      }
      event.preventDefault()

      if (callbacks.current.resolveDrop) {
        s.x = event.clientX
        s.y = event.clientY
        s.copy = callbacks.current.canCopy && (event.ctrlKey || event.altKey)
        aim(s)
        return
      }

      const current = previewRef.current ?? lanesRef.current
      const inside = (el: HTMLElement) => {
        const r = el.getBoundingClientRect()
        return event.clientX >= r.left && event.clientX <= r.right && event.clientY >= r.top && event.clientY <= r.bottom
      }

      // Which item is under the pointer? Its slot, in its lane, is where the dragged one goes.
      let next: HeaderButtonLayout | null = null
      for (const [otherId, el] of nodes.current) {
        if (s.ids.includes(otherId) || !inside(el)) continue
        const lane = current.find((entry) => entry.buttonIds.includes(otherId))
        if (lane) next = layoutAfterMoveMany(current, s.ids, lane.groupId, lane.buttonIds.indexOf(otherId))
        break
      }
      // Otherwise, over a lane's own empty space: the end of that lane.
      if (!next) {
        for (const [laneId, el] of laneNodes.current) {
          if (!inside(el)) continue
          const lane = current.find((entry) => entry.groupId === laneId)
          if (lane && !s.ids.every((id) => lane.buttonIds.includes(id))) next = layoutAfterMoveMany(current, s.ids, laneId)
          break
        }
      }
      if (next && !layoutsEqual(next, current)) setPreview(next)

      // Several buttons: a floating stack follows the pointer (the buttons themselves hold their new slots).
      if (s.ids.length > 1) {
        setGhost({ ids: s.ids, primaryId: s.id, x: event.clientX, y: event.clientY, grabX: s.grabX, grabY: s.grabY, copy: false })
        return
      }

      // Follow the pointer: offset from where the item's own slot now sits.
      const el = nodes.current.get(s.id)
      if (el) {
        const prev = dragRef.current?.id === s.id ? dragRef.current : { x: 0, y: 0 }
        const r = el.getBoundingClientRect()
        const naturalLeft = r.left - prev.x
        const naturalTop = r.top - prev.y
        setDrag({ id: s.id, x: event.clientX - s.grabX - naturalLeft, y: event.clientY - s.grabY - naturalTop })
      }
    }
    function onUp(event: globalThis.PointerEvent) {
      if (stateRef.current?.pointerId === event.pointerId) finish(true)
    }
    function onCancel(event: globalThis.PointerEvent) {
      if (stateRef.current?.pointerId === event.pointerId) finish(false)
    }
    function onKey(event: KeyboardEvent) {
      const s = stateRef.current
      if (!s?.dragging) return
      if (event.key === 'Escape') finish(false)
      if ((event.key !== 'Control' && event.key !== 'Alt') || !callbacks.current.resolveDrop) return
      // Alt on its own would open the browser's menu bar.
      event.preventDefault()
      s.copy = callbacks.current.canCopy && (event.ctrlKey || event.altKey)
      aim(s)
    }
    // Ctrl + click on a Mac is a right-click: the press belongs to the menu it opens.
    function onContextMenu() {
      if (stateRef.current && !stateRef.current.touch && !stateRef.current.dragging) finish(false)
    }
    window.addEventListener('keydown', onKey)
    window.addEventListener('keyup', onKey)
    window.addEventListener('contextmenu', onContextMenu, true)
    window.addEventListener('pointermove', onMove, { passive: false })
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onCancel)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('keyup', onKey)
      window.removeEventListener('contextmenu', onContextMenu, true)
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onCancel)
    }
  }, [finish])

  function itemProps(id: string) {
    const isDragging = drag?.id === id
    return {
      ref: (el: HTMLElement | null) => {
        if (el) nodes.current.set(id, el)
        else nodes.current.delete(id)
      },
      onPointerDown: (event: PointerEvent<HTMLElement>) => {
        if (!enabled || event.button !== 0) return
        if ((event.target as HTMLElement).closest('[data-reorder-ignore]')) return
        // An open menu belongs to the item in React's tree but is drawn elsewhere: a press in it is not a press here.
        if (!event.currentTarget.contains(event.target as Node)) return
        swallowClickUntil.current = 0
        // Measured from the item itself, not the pressed element: a press can start on a handle inside it.
        const r = (nodes.current.get(id) ?? event.currentTarget).getBoundingClientRect()
        stateRef.current = {
          id,
          ids: [id],
          pointerId: event.pointerId,
          startX: event.clientX,
          startY: event.clientY,
          grabX: event.clientX - r.left,
          grabY: event.clientY - r.top,
          dragging: false,
          held: false,
          touch: event.pointerType !== 'mouse',
          x: event.clientX,
          y: event.clientY,
          copy: false,
        }
        if (holdTimer.current) clearTimeout(holdTimer.current)
        if (onHold) {
          holdTimer.current = setTimeout(() => {
            const s = stateRef.current
            if (s && s.id === id && !s.dragging) s.held = true
          }, HOLD_MS)
        }
      },
      onClickCapture: (event: MouseEvent<HTMLElement>) => {
        if (Date.now() >= swallowClickUntil.current || !event.currentTarget.contains(event.target as Node)) return
        swallowClickUntil.current = 0
        event.preventDefault()
        event.stopPropagation()
      },
      style: enabled
        ? {
            touchAction: 'none',
            // iPad and iPhone: a long press must not open the system's own callout or select text.
            WebkitTouchCallout: 'none',
            WebkitUserSelect: 'none',
            userSelect: 'none',
            cursor: isDragging ? 'grabbing' : 'grab',
            ...(isDragging ? { transform: `translate(${drag.x}px, ${drag.y}px)`, zIndex: 20 } : null),
          }
        : {},
      ...(isDragging ? { 'data-dragging': '' as const } : null),
    }
  }

  const laneRef = (laneId: string) => (el: HTMLElement | null) => {
    if (el) laneNodes.current.set(laneId, el)
    else laneNodes.current.delete(laneId)
  }

  const owns = useCallback((el: Element) => [...nodes.current.values()].some((node) => node === el), [])

  return { lanes: preview ?? lanes, draggingId: drag?.id ?? null, draggingIds, ghost, owns, itemProps, laneRef }
}
