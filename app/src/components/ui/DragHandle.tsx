import { GripVertical } from 'lucide-react'
import type { ListReorder } from '@/components/ui/useListReorder'
import { cn } from '@/lib/utils'

/**
 * The grip a list row is dragged by (see `useListReorder`). Focusable, so the
 * arrow keys can move the row too. Sized like `RowIconButton`, so it sits in
 * the same row of controls without a one-off look.
 */
export function DragHandle({
  label,
  verb = 'Reorder',
  handle,
  disabled,
  className,
}: {
  /** What is being moved, e.g. "Activity quality" → "Reorder Activity quality". */
  label: string
  /** The action the grip performs, before `label`. */
  verb?: string
  handle: ReturnType<ListReorder['handleProps']>
  disabled?: boolean
  className?: string
}) {
  const text = `${verb} ${label}`
  return (
    <button
      type="button"
      aria-label={`${text}. Drag, or use the arrow keys.`}
      title={text}
      disabled={disabled}
      aria-roledescription="drag handle"
      {...handle}
      className={cn(
        'flex size-[32px] shrink-0 items-center justify-center rounded-md text-ink-dim transition-colors hover:bg-surface-2 hover:text-ink active:bg-surface-2 disabled:pointer-events-none disabled:opacity-30',
        className,
      )}
    >
      <GripVertical aria-hidden="true" className="size-[14px]" />
    </button>
  )
}
