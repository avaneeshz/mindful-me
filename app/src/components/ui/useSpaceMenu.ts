import { useEffect, useRef, useState, type MouseEvent, type PointerEvent } from 'react'
import type { Point } from '@/domain/dropTargets'
import { HOLD_MS } from '@/components/ui/usePointerReorder'
import { REORDER_ITEM_ATTR } from '@/components/ui/useSelectableReorder'

/** Marks a control that also counts as empty space, such as the "Add tile" square at the end of a row. */
export const SPACE_ATTR = 'data-space'
/** On a surface with this menu: a finger held on its text must not select it or open the system's own callout. */
export const spaceClass = 'select-none [-webkit-touch-callout:none]'
/** Finger travel that means "scrolling", not holding. */
const TRAVEL = 10

/** True when the press is on the surface itself: not on an item, a control or a window open inside it. */
function isSpace(event: { target: EventTarget; currentTarget: Element }): boolean {
  const target = event.target as Element
  const surface = event.currentTarget
  if (!surface.contains(target)) return false
  if (target.closest(`[${SPACE_ATTR}]`)) return true
  const taken = target.closest(`button, a, input, textarea, select, label, [role="dialog"], [role="alertdialog"], [${REORDER_ITEM_ATTR}]`)
  return !taken || taken === surface || !surface.contains(taken)
}

/**
 * The menu of empty space: right-click it, or hold it with a finger. Spread `spaceProps(id)` on each
 * surface; `menu` says which one was asked and where to draw the menu.
 */
export function useSpaceMenu(enabled: boolean) {
  const [menu, setMenu] = useState<{ id: string; at: Point } | null>(null)
  const press = useRef<{ at: Point; held: boolean; timer: ReturnType<typeof setTimeout> } | null>(null)
  const swallowClickUntil = useRef(0)

  function cancel() {
    if (press.current) clearTimeout(press.current.timer)
    press.current = null
  }
  useEffect(() => cancel, [])

  const spaceProps = (id: string) =>
    enabled
      ? {
          onContextMenu: (event: MouseEvent<HTMLElement>) => {
            if (!isSpace(event)) return
            event.preventDefault()
            // On touch the same event comes from a hold, which opens the menu when the finger lifts.
            if (!press.current) setMenu({ id, at: { x: event.clientX, y: event.clientY } })
          },
          onPointerDown: (event: PointerEvent<HTMLElement>) => {
            cancel()
            if (event.pointerType === 'mouse' || !isSpace(event)) return
            const current = {
              at: { x: event.clientX, y: event.clientY },
              held: false,
              timer: setTimeout(() => {
                current.held = true
              }, HOLD_MS),
            }
            press.current = current
          },
          onPointerMove: (event: PointerEvent<HTMLElement>) => {
            const at = press.current?.at
            if (at && Math.hypot(event.clientX - at.x, event.clientY - at.y) > TRAVEL) cancel()
          },
          onPointerUp: () => {
            if (press.current?.held) {
              setMenu({ id, at: press.current.at })
              // The click that follows a hold is part of it.
              swallowClickUntil.current = Date.now() + 500
            }
            cancel()
          },
          onPointerCancel: cancel,
          onClickCapture: (event: MouseEvent<HTMLElement>) => {
            if (Date.now() >= swallowClickUntil.current) return
            swallowClickUntil.current = 0
            event.preventDefault()
            event.stopPropagation()
          },
        }
      : {}

  return { menu, closeMenu: () => setMenu(null), spaceProps }
}
