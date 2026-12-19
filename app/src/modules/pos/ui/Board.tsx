import { useEffect, useState } from 'react'
import { ChevronDown, Plus } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { usePointerReorder } from '@/components/ui/usePointerReorder'
import { adjacentStage, stagesOf, ticketsInStage } from '../domain/board'
import type { PosBoardData, PosCategory, PosStage, PosTicket } from '../domain/types'
import { TicketCard, type TicketDrag } from './TicketCard'

interface BoardProps {
  data: PosBoardData
  /** Tickets after the type-of-work filter. */
  tickets: PosTicket[]
  categories: PosCategory[]
  pending: ReadonlySet<string>
  canCreate: boolean
  onNewTicket: (category: PosCategory) => void
  onOpenTicket: (ticket: PosTicket) => void
  onMoveTicket: (ticket: PosTicket, stage: PosStage) => void
  onCustomize: () => void
}

export function Board({ data, tickets, categories, pending, canCreate, onNewTicket, onOpenTicket, onMoveTicket, onCustomize }: BoardProps) {
  const typeName = (id: string) => data.workTypes.find((t) => t.id === id)?.name ?? 'Unknown type'

  return (
    <div className="flex flex-col gap-2xl">
      {categories.map((category) => (
        <Lane
          key={category.id}
          category={category}
          stages={stagesOf(data.stages, category.id)}
          tickets={tickets.filter((t) => t.categoryId === category.id)}
          prefix={data.settings.ticketPrefix}
          typeName={typeName}
          pending={pending}
          canCreate={canCreate}
          onNewTicket={() => onNewTicket(category)}
          onOpenTicket={onOpenTicket}
          onMoveTicket={onMoveTicket}
          onCustomize={onCustomize}
        />
      ))}
    </div>
  )
}

function Lane({
  category,
  stages,
  tickets,
  prefix,
  typeName,
  pending,
  canCreate,
  onNewTicket,
  onOpenTicket,
  onMoveTicket,
  onCustomize,
}: {
  category: PosCategory
  stages: PosStage[]
  tickets: PosTicket[]
  prefix: string
  typeName: (id: string) => string
  pending: ReadonlySet<string>
  canCreate: boolean
  onNewTicket: () => void
  onOpenTicket: (t: PosTicket) => void
  onMoveTicket: (t: PosTicket, s: PosStage) => void
  onCustomize: () => void
}) {
  const [open, setOpen] = useState(true)
  const bodyId = `pos-lane-${category.id}`

  // A dropped ticket stays in its new stage while the server saves the move (every POS write
  // waits for the server); a failure puts it back, with a notice.
  const [held, setHeld] = useState<{ id: string; stageId: string } | null>(null)
  useEffect(() => {
    if (held && !pending.has(`ticket:${held.id}`)) setHeld(null)
  }, [held, pending])
  const placed = held ? tickets.map((t) => (t.id === held.id ? { ...t, stageId: held.stageId } : t)) : tickets
  const byId = new Map(placed.map((t) => [t.id, t]))

  // Drag a ticket's grip — mouse on a PC, finger on a phone or iPad — onto another stage.
  // Each stage is a lane of the shared pointer-reorder engine; within a stage, tickets keep their number order.
  const reorder = usePointerReorder({
    lanes: stages.map((stage) => ({ groupId: stage.id, buttonIds: ticketsInStage(placed, stage.id).map((t) => t.id) })),
    enabled: true,
    onCommit: (layout) => {
      for (const lane of layout) {
        for (const id of lane.buttonIds) {
          const ticket = byId.get(id)
          const stage = stages.find((s) => s.id === lane.groupId)
          if (!ticket || !stage || ticket.stageId === stage.id) continue
          setHeld({ id, stageId: stage.id })
          onMoveTicket(ticket, stage)
        }
      }
    },
  })
  const overStage = reorder.draggingId ? reorder.lanes.find((lane) => lane.buttonIds.includes(reorder.draggingId!))?.groupId ?? null : null
  const dragFor = (ticket: PosTicket): TicketDrag => {
    const props = reorder.itemProps(ticket.id)
    return {
      ref: props.ref,
      style: { transform: props.style.transform, zIndex: props.style.zIndex },
      dragging: reorder.draggingId === ticket.id,
      onHandlePointerDown: (event) => {
        if (pending.has(`ticket:${ticket.id}`) || event.button !== 0) return
        event.preventDefault() // no text selection while dragging
        props.onPointerDown(event)
      },
      handleStyle: { touchAction: props.style.touchAction, cursor: props.style.cursor },
    }
  }

  return (
    <section aria-label={category.name} className="rounded-lg border border-line bg-surface-2/40">
      <header className="flex items-center justify-between gap-md px-md py-sm">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={bodyId}
          onClick={() => setOpen((v) => !v)}
          className="flex min-h-control min-w-0 items-center gap-sm rounded-md pr-md text-left hover:text-ink"
        >
          <ChevronDown aria-hidden="true" className={cn('size-[18px] shrink-0 text-ink-dim transition-transform', !open && '-rotate-90')} />
          <h2 className="truncate text-brand font-semibold text-ink">{category.name}</h2>
          <span className="shrink-0 rounded-full border border-line px-sm text-caption text-ink-dim">
            {tickets.length} {tickets.length === 1 ? 'ticket' : 'tickets'}
          </span>
        </button>
        <Button variant="outline" onClick={onNewTicket} disabled={!canCreate || stages.length === 0} title={stages.length === 0 ? 'Add a stage first' : undefined}>
          <Plus aria-hidden="true" className="size-[16px]" />
          <span className="mobile:sr-only">New ticket</span>
        </Button>
      </header>

      {open ? (
        <div id={bodyId} className="px-md pb-md">
          {stages.length === 0 ? (
            <div className="rounded-md border border-dashed border-line p-lg text-center">
              <p className="text-body text-ink-dim">This category has no stages yet.</p>
              <Button variant="accent" size="inline" className="mt-sm" onClick={onCustomize}>
                Add stages
              </Button>
            </div>
          ) : (
            <div className="-mx-md flex snap-x snap-mandatory gap-md overflow-x-auto px-md pb-sm mobile:gap-sm">
              {stages.map((stage) => {
                const inStage = (reorder.lanes.find((lane) => lane.groupId === stage.id)?.buttonIds ?? []).flatMap((id) => byId.get(id) ?? [])
                const draggedFrom = reorder.draggingId ? byId.get(reorder.draggingId)?.stageId : undefined
                return (
                  <div
                    key={stage.id}
                    ref={reorder.laneRef(stage.id)}
                    role="group"
                    aria-label={`${stage.name}, ${inStage.length} ${inStage.length === 1 ? 'ticket' : 'tickets'}`}
                    className={cn(
                      'flex w-[280px] shrink-0 snap-start flex-col gap-sm rounded-md bg-bg/60 p-sm transition-colors mobile:w-[82vw]',
                      overStage === stage.id && draggedFrom !== stage.id && 'bg-ink/10 outline outline-2 outline-ink',
                    )}
                  >
                    <h3 className="flex items-center justify-between px-xs pt-xs text-caption font-semibold uppercase tracking-tag text-ink-dim">
                      <span className="truncate">{stage.name}</span>
                      <span className="font-normal">{inStage.length}</span>
                    </h3>
                    {inStage.length === 0 ? (
                      <p className="rounded-sm border border-dashed border-line px-md py-lg text-center text-caption text-ink-dim">
                        No tickets
                      </p>
                    ) : (
                      inStage.map((ticket) => (
                        <TicketCard
                          key={ticket.id}
                          ticket={ticket}
                          prefix={prefix}
                          workTypeName={typeName(ticket.workTypeId)}
                          previous={adjacentStage(stages, ticket.stageId, -1)}
                          next={adjacentStage(stages, ticket.stageId, 1)}
                          busy={pending.has(`ticket:${ticket.id}`)}
                          drag={dragFor(ticket)}
                          onOpen={() => onOpenTicket(ticket)}
                          onMove={(target) => {
                            setHeld({ id: ticket.id, stageId: target.id })
                            onMoveTicket(ticket, target)
                          }}
                        />
                      ))
                    )}
                  </div>
                )
              })}
            </div>
          )}
        </div>
      ) : null}
    </section>
  )
}
