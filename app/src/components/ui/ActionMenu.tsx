import type { MouseEvent, ReactNode } from 'react'
import * as Popover from '@radix-ui/react-popover'
import { REORDER_ITEM_ATTR } from '@/components/ui/useSelectableReorder'

/**
 * The small menu an item opens on a long press, a right-click or its "more" button. Place it inside
 * the item's own positioned wrapper: it anchors to that box.
 *
 * It stays open when the finger that opened it lifts: the browser then moves focus to the item
 * underneath, which must not count as leaving the menu.
 */
export function ActionMenu({
  open,
  onOpenChange,
  label,
  trigger,
  children,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  label: string
  /** A visible button that opens it, for items that have one. */
  trigger?: ReactNode
  children: ReactNode
}) {
  return (
    <Popover.Root open={open} onOpenChange={onOpenChange}>
      {trigger ? <Popover.Trigger asChild>{trigger}</Popover.Trigger> : <Popover.Anchor className="pointer-events-none absolute inset-0" />}
      <Popover.Portal>
        <Popover.Content
          align={trigger ? 'end' : 'start'}
          sideOffset={6}
          collisionPadding={8}
          aria-label={label}
          onFocusOutside={(event) => event.preventDefault()}
          {...{ [REORDER_ITEM_ATTR]: '' }}
          className="z-[60] flex w-[240px] max-w-[calc(100vw-16px)] flex-col rounded-md border border-line bg-surface p-xs shadow-elevation-2 focus:outline-none"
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
