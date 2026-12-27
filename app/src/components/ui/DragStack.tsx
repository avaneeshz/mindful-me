import { createPortal } from 'react-dom'
import { Plus } from 'lucide-react'
import type { DragGhost } from '@/components/ui/usePointerReorder'

/**
 * What follows the pointer during a drag: the pressed item's own label on top and, when several
 * travel together, two layers fanned out behind it and a count. While Ctrl / Option is held it says
 * that letting go copies. Purely visual.
 */
export function DragStack({ ghost, label }: { ghost: DragGhost | null; label: string }) {
  if (!ghost || typeof document === 'undefined') return null
  const many = ghost.ids.length > 1
  return createPortal(
    <div
      aria-hidden="true"
      data-drag-ghost=""
      className="pointer-events-none fixed left-0 top-0 z-[80]"
      // Held by its middle, just above the finger or cursor, so the spot being aimed at stays visible.
      style={{ transform: `translate3d(${ghost.x}px, ${ghost.y}px, 0) translate(-50%, calc(-100% - 10px))` }}
    >
      <div className="relative">
        {ghost.ids.length > 2 && (
          <span className="absolute inset-0 translate-x-[12px] translate-y-[12px] animate-stack-fan rounded-full border border-inv-bg bg-inv-bg/60" />
        )}
        {many && <span className="absolute inset-0 translate-x-[6px] translate-y-[6px] animate-stack-fan rounded-full border border-inv-bg bg-inv-bg/80" />}
        <span className="relative flex animate-stack-pop items-center gap-xs whitespace-nowrap rounded-full border border-inv-bg bg-inv-bg px-md py-[7px] text-body font-semibold text-inv-ink shadow-elevation-2">
          {ghost.copy && (
            <span className="flex items-center gap-px border-r border-inv-ink/40 pr-xs">
              <Plus className="size-[14px]" />
              Copy
            </span>
          )}
          {label}
          {many && (
            <span className="absolute -right-[8px] -top-[8px] flex size-[22px] items-center justify-center rounded-full border-2 border-bg bg-surface text-nano font-bold text-ink shadow-elevation-1">
              {ghost.ids.length}
            </span>
          )}
        </span>
      </div>
    </div>,
    document.body,
  )
}
