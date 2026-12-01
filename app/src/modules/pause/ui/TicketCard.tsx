import { ChevronLeft, ChevronRight } from 'lucide-react'
import { cn } from '@/lib/utils'
import { ticketKey } from '../domain/labels'
import type { PauseStage, PauseTicket } from '../domain/types'

/**
 * A ticket on the board shows only its id, title and type of work; everything
 * else is in the dialog. Dragging is the mouse shortcut — the arrow buttons are
 * the tap/keyboard way to do the same move (always visible on touch).
 */
export function TicketCard({
  ticket,
  prefix,
  workTypeName,
  previous,
  next,
  busy,
  onOpen,
  onMove,
  onDragStart,
  onDragEnd,
}: {
  ticket: PauseTicket
  prefix: string
  workTypeName: string
  previous: PauseStage | null
  next: PauseStage | null
  busy: boolean
  onOpen: () => void
  onMove: (stage: PauseStage) => void
  onDragStart: () => void
  onDragEnd: () => void
}) {
  const key = ticketKey(prefix, ticket.number)
  const arrow =
    'flex size-[28px] items-center justify-center rounded-sm text-ink-dim transition-opacity hover:bg-ink/10 hover:text-ink disabled:opacity-30 ' +
    'hoverable:opacity-0 hoverable:group-hover:opacity-100 hoverable:group-focus-within:opacity-100'
  return (
    <article
      draggable={!busy}
      aria-busy={busy}
      onDragStart={(event) => {
        event.dataTransfer.effectAllowed = 'move'
        event.dataTransfer.setData('text/plain', ticket.id)
        onDragStart()
      }}
      onDragEnd={onDragEnd}
      className={cn(
        'group rounded-md border border-line bg-surface shadow-elevation-1 transition-colors hover:border-ink',
        busy && 'opacity-60',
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
      <div className="flex items-center justify-between gap-sm px-md pb-sm">
        <span className="truncate rounded-full border border-line px-sm py-xs text-caption text-ink-dim">{workTypeName}</span>
        <span className="flex shrink-0 items-center">
          <button
            type="button"
            className={arrow}
            disabled={!previous || busy}
            aria-label={previous ? `Move ${key} back to ${previous.name}` : `${key} is in the first stage`}
            onClick={() => previous && onMove(previous)}
          >
            <ChevronLeft aria-hidden="true" className="size-[16px]" />
          </button>
          <button
            type="button"
            className={arrow}
            disabled={!next || busy}
            aria-label={next ? `Move ${key} forward to ${next.name}` : `${key} is in the last stage`}
            onClick={() => next && onMove(next)}
          >
            <ChevronRight aria-hidden="true" className="size-[16px]" />
          </button>
        </span>
      </div>
    </article>
  )
}
