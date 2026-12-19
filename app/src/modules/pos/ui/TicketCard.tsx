import type { CSSProperties, KeyboardEvent, PointerEvent } from 'react'
import { DragHandle } from '@/components/ui/DragHandle'
import { cn } from '@/lib/utils'
import { ticketKey } from '../domain/labels'
import type { PosStage, PosTicket } from '../domain/types'

/** What the board's drag engine hands a card: the card itself moves, the grip starts the drag. */
export interface TicketDrag {
  ref: (el: HTMLElement | null) => void
  style: CSSProperties
  dragging: boolean
  onHandlePointerDown: (event: PointerEvent<HTMLElement>) => void
  handleStyle: CSSProperties
}

/**
 * A ticket on the board shows only its id, title and type of work; everything
 * else is in the dialog. Drag the grip — mouse or finger — to another stage.
 * Only the grip starts a drag, so swiping across the stages still scrolls.
 * With the grip focused, the left / right arrow keys move the ticket one stage.
 */
export function TicketCard({
  ticket,
  prefix,
  workTypeName,
  previous,
  next,
  busy,
  drag,
  onOpen,
  onMove,
}: {
  ticket: PosTicket
  prefix: string
  workTypeName: string
  previous: PosStage | null
  next: PosStage | null
  busy: boolean
  drag: TicketDrag
  onOpen: () => void
  onMove: (stage: PosStage) => void
}) {
  const key = ticketKey(prefix, ticket.number)
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    const target = event.key === 'ArrowLeft' ? previous : event.key === 'ArrowRight' ? next : undefined
    if (target === undefined) return
    event.preventDefault()
    if (target && !busy) onMove(target)
  }
  return (
    <article
      ref={drag.ref}
      style={drag.style}
      data-dragging={drag.dragging ? '' : undefined}
      aria-busy={busy}
      className={cn(
        'group relative rounded-md border border-line bg-surface shadow-elevation-1 transition-colors hover:border-ink',
        busy && 'opacity-60',
        drag.dragging && 'border-ink shadow-elevation-2',
      )}
    >
      <button
        type="button"
        onClick={onOpen}
        className="block w-full rounded-t-md px-md pb-xs pt-md text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
      >
        <span className="block font-mono text-caption font-semibold text-ink-dim">{key}</span>
        <span className="mt-xs line-clamp-3 block text-entry-name font-medium text-ink">{ticket.title}</span>
      </button>
      <div className="flex items-center justify-between gap-sm pb-sm pl-md pr-xs">
        <span className="truncate rounded-full border border-line px-sm py-xs text-caption text-ink-dim">{workTypeName}</span>
        {(previous || next) && (
          <DragHandle
            verb="Move"
            label={`${key} to another stage`}
            disabled={busy}
            handle={{ onPointerDown: drag.onHandlePointerDown, onKeyDown, style: drag.handleStyle }}
          />
        )}
      </div>
    </article>
  )
}
