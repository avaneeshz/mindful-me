import type { MouseEvent, ReactNode } from 'react'
import type { Point } from '@/domain/dropTargets'
import * as Popover from '@radix-ui/react-popover'
import { KEEP_SELECTION_ATTR } from '@/components/ui/useSelectableReorder'

/**
 * The small menu opened by a long press or a right-click. Place it inside the item's own positioned
 * wrapper: it anchors to that box, or to `at` (a point on the screen) for the menu of empty space.
 *
 * It stays open when the finger that opened it lifts: the browser then moves focus to the item
 * underneath, which must not count as leaving the menu.
 */
export function ActionMenu({
  open,
  onOpenChange,
  label,
  at,
  children,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  label: string
  at?: Point
  children: ReactNode
}) {
  return (
    <Popover.Root open={open} onOpenChange={onOpenChange}>
      {at ? (
        <Popover.Anchor virtualRef={{ current: { getBoundingClientRect: () => new DOMRect(at.x, at.y, 0, 0) } }} />
      ) : (
        <Popover.Anchor className="pointer-events-none absolute inset-0" />
      )}
      <Popover.Portal>
        <Popover.Content
          align="start"
          sideOffset={6}
          collisionPadding={8}
          aria-label={label}
          onFocusOutside={(event) => event.preventDefault()}
          {...{ [KEEP_SELECTION_ATTR]: '' }}
          className="z-[60] flex w-[260px] max-w-[calc(100vw-16px)] flex-col rounded-md border border-line bg-surface p-xs shadow-elevation-2 focus:outline-none"
        >
          {children}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}

/** Right-click opens an item's menu. On touch the same event comes from a long press, which already opens it on release. */
export function openMenuFromEvent(event: MouseEvent, open: () => void): void {
  event.preventDefault()
  if ((event.nativeEvent as unknown as PointerEvent).pointerType !== 'touch') open()
}
