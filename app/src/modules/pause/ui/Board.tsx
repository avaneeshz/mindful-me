import { useState } from 'react'
import { ChevronDown, Plus } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { adjacentStage, stagesOf, ticketsInStage } from '../domain/board'
import type { PauseBoardData, PauseCategory, PauseStage, PauseTicket } from '../domain/types'
import { TicketCard } from './TicketCard'

interface BoardProps {
  data: PauseBoardData
  /** Tickets after the type-of-work filter. */
  tickets: PauseTicket[]
  categories: PauseCategory[]
  pending: ReadonlySet<string>
  canCreate: boolean
  onNewTicket: (category: PauseCategory) => void
  onOpenTicket: (ticket: PauseTicket) => void
  onMoveTicket: (ticket: PauseTicket, stage: PauseStage) => void
  onCustomize: () => void
}

export function Board({ data, tickets, categories, pending, canCreate, onNewTicket, onOpenTicket, onMoveTicket, onCustomize }: BoardProps) {
  const [dragging, setDragging] = useState<PauseTicket | null>(null)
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
          dragging={dragging}
          canCreate={canCreate}
          onNewTicket={() => onNewTicket(category)}
          onOpenTicket={onOpenTicket}
          onMoveTicket={onMoveTicket}
          onDragStart={setDragging}
          onDragEnd={() => setDragging(null)}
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
  dragging,
  canCreate,
  onNewTicket,
  onOpenTicket,
  onMoveTicket,
  onDragStart,
  onDragEnd,
  onCustomize,
}: {
  category: PauseCategory
  stages: PauseStage[]
  tickets: PauseTicket[]
  prefix: string
  typeName: (id: string) => string
  pending: ReadonlySet<string>
  dragging: PauseTicket | null
  canCreate: boolean
  onNewTicket: () => void
  onOpenTicket: (t: PauseTicket) => void
  onMoveTicket: (t: PauseTicket, s: PauseStage) => void
  onDragStart: (t: PauseTicket) => void
  onDragEnd: () => void
  onCustomize: () => void
}) {
  const [open, setOpen] = useState(true)
  const [overStage, setOverStage] = useState<string | null>(null)
  const bodyId = `pause-lane-${category.id}`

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
                const inStage = ticketsInStage(tickets, stage.id)
                const droppable = dragging !== null && dragging.categoryId === category.id && dragging.stageId !== stage.id
                return (
                  <div
                    key={stage.id}
                    role="group"
                    aria-label={`${stage.name}, ${inStage.length} ${inStage.length === 1 ? 'ticket' : 'tickets'}`}
                    onDragOver={(event) => {
                      if (!droppable) return
                      event.preventDefault()
                      setOverStage(stage.id)
                    }}
                    onDragLeave={() => setOverStage((current) => (current === stage.id ? null : current))}
                    onDrop={(event) => {
                      event.preventDefault()
                      setOverStage(null)
                      if (droppable && dragging) onMoveTicket(dragging, stage)
                    }}
                    className={cn(
                      'flex w-[280px] shrink-0 snap-start flex-col gap-sm rounded-md bg-bg/60 p-sm transition-colors mobile:w-[82vw]',
                      overStage === stage.id && 'bg-ink/10 outline outline-2 outline-ink',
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
                          onOpen={() => onOpenTicket(ticket)}
                          onMove={(target) => onMoveTicket(ticket, target)}
                          onDragStart={() => onDragStart(ticket)}
                          onDragEnd={onDragEnd}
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
