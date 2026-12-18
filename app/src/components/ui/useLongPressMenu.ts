import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'

/** How long a press must last to open an item's menu. */
export const LONG_PRESS_MS = 500
const MOVE_TOLERANCE_PX = 8

/**
 * Which item's action menu is open, and the handlers that open it: a long press (any pointer) or a
 * right-click. Moving more than a few pixels cancels the press, so a drag never opens a menu.
 * `ignoreWithin` is a selector whose controls (their own buttons) never start a press.
 */
export function useLongPressMenu<Id extends string | number>({
  enabled,
  ignoreWithin = '[data-reorder-ignore]',
}: {
  enabled: boolean
  ignoreWithin?: string
}) {
  const [menuId, setMenuId] = useState<Id | null>(null)
  const press = useRef<{ timer: ReturnType<typeof setTimeout>; x: number; y: number } | null>(null)

  const cancelPress = useCallback(() => {
    if (press.current) clearTimeout(press.current.timer)
    press.current = null
  }, [])

  useEffect(() => {
    if (!enabled) setMenuId(null)
  }, [enabled])
  useEffect(() => cancelPress, [cancelPress])

  const startPress = (id: Id, event: ReactPointerEvent) => {
    if (!enabled || event.button !== 0 || (event.target as HTMLElement).closest(ignoreWithin)) return
    cancelPress()
    press.current = {
      x: event.clientX,
      y: event.clientY,
      timer: setTimeout(() => {
        press.current = null
        setMenuId(id)
      }, LONG_PRESS_MS),
    }
  }
  const movePress = (event: ReactPointerEvent) => {
    const p = press.current
    if (p && Math.hypot(event.clientX - p.x, event.clientY - p.y) > MOVE_TOLERANCE_PX) cancelPress()
  }
  const openOnContextMenu = (id: Id) => (event: { preventDefault: () => void }) => {
    if (!enabled) return
    event.preventDefault()
    cancelPress()
    setMenuId(id)
  }

  return { menuId, setMenuId, startPress, movePress, cancelPress, openOnContextMenu }
}
