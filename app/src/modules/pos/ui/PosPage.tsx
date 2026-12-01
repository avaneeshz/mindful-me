import { useMemo, useState } from 'react'
import { AlertTriangle, Loader2, Plus, RefreshCw, Settings2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { usePosBoard } from '../data/usePosBoard'
import { sortedCategories, visibleTickets } from '../domain/board'
import { labelFor } from '../domain/labels'
import type { PosCategory, PosStage, PosTicket } from '../domain/types'
import { Board } from './Board'
import { CustomizeDialog, type CustomizeTab } from './CustomizeDialog'
import { NoticeStack } from './NoticeStack'
import { TicketDialog, type TicketDialogTarget } from './TicketDialog'
import { WorkTypeFilter } from './WorkTypeFilter'

export function PosPage() {
  const board = usePosBoard()
  const { state, pending } = board
  const [hiddenTypes, setHiddenTypes] = useState<ReadonlySet<string>>(new Set())
  const [ticketTarget, setTicketTarget] = useState<TicketDialogTarget | null>(null)
  const [customizeTab, setCustomizeTab] = useState<CustomizeTab | null>(null)

  const data = state.status === 'ready' ? state.data : null
  const categories = useMemo(() => (data ? sortedCategories(data.categories) : []), [data])
  const tickets = useMemo(() => (data ? visibleTickets(data.tickets, hiddenTypes) : []), [data, hiddenTypes])

  // Keep a dialog pointed at the live ticket: a save returns the server's copy.
  const liveTarget: TicketDialogTarget | null =
    ticketTarget?.kind === 'edit' && data
      ? { kind: 'edit', ticket: data.tickets.find((t) => t.id === ticketTarget.ticket.id) ?? ticketTarget.ticket }
      : ticketTarget

  return (
    <div className="flex flex-col gap-lg pb-5xl pt-lg">
      <header className="flex flex-wrap items-end justify-between gap-md">
        <div>
          <h1 className="text-h1 font-semibold text-ink">POS</h1>
          <p className="mt-xs text-body text-ink-dim">Product Operating System — your workflow board. Everything here is saved to the server.</p>
        </div>
        {data ? (
          <div className="flex flex-wrap items-center gap-sm">
            <WorkTypeFilter
              label={labelFor(data.settings, 'workType')}
              workTypes={data.workTypes}
              hidden={hiddenTypes}
              onChange={setHiddenTypes}
              onManage={() => setCustomizeTab('types')}
            />
            <Button variant="outline" onClick={() => setCustomizeTab('board')}>
              <Settings2 aria-hidden="true" className="size-[16px]" />
              Customize
            </Button>
          </div>
        ) : null}
      </header>

      {state.status === 'loading' ? (
        <div role="status" className="flex items-center justify-center gap-md rounded-lg border border-line py-5xl text-body text-ink-dim">
          <Loader2 aria-hidden="true" className="size-[20px] animate-spin" />
          Loading your board…
        </div>
      ) : null}

      {state.status === 'error' ? (
        <div role="alert" className="flex flex-col items-center gap-md rounded-lg border border-ink p-3xl text-center">
          <AlertTriangle aria-hidden="true" className="size-[24px] text-ink" />
          <p className="text-brand font-semibold text-ink">Couldn’t load your board</p>
          <p className="max-w-[460px] text-body text-ink-dim">{state.message}</p>
          {state.detail ? <p className="max-w-[460px] break-words font-mono text-caption text-ink-dim">{state.detail}</p> : null}
          <Button variant="outline" onClick={() => void board.reload()}>
            <RefreshCw aria-hidden="true" className="size-[16px]" />
            Try again
          </Button>
        </div>
      ) : null}

      {data && categories.length === 0 ? (
        <div className="flex flex-col items-center gap-md rounded-lg border border-dashed border-line p-3xl text-center">
          <p className="text-brand font-semibold text-ink">Set up your board</p>
          <p className="max-w-[460px] text-body text-ink-dim">
            Create categories with their own stages, tag tickets by type of work, and move them along as you go. Start from a ready-made board or build your own.
          </p>
          <div className="flex flex-wrap justify-center gap-sm">
            <Button onClick={() => void board.createStarterBoard()} disabled={pending.has('starter')}>
              {pending.has('starter') ? <Loader2 aria-hidden="true" className="size-[16px] animate-spin" /> : null}
              Start with a template
            </Button>
            <Button variant="outline" onClick={() => setCustomizeTab('board')}>
              <Plus aria-hidden="true" className="size-[16px]" />
              Build my own
            </Button>
          </div>
          <p className="text-caption text-ink-dim">Template: Easy, Medium and Hard, each with Drafted → Groomed → Ready for development → In development → Test → Done.</p>
        </div>
      ) : null}

      {data && categories.length > 0 ? (
        <>
          {data.workTypes.length === 0 ? (
            <p className="rounded-md border border-line px-md py-sm text-body text-ink-dim">
              Add a type of work before creating tickets.{' '}
              <Button variant="accent" size="inline" onClick={() => setCustomizeTab('types')}>Add types</Button>
            </p>
          ) : null}
          {data.tickets.length > 0 && tickets.length === 0 ? (
            <p role="status" className="rounded-md border border-line px-md py-sm text-body text-ink-dim">
              Every type of work is hidden. Use the filter above to show some.
            </p>
          ) : null}
          <Board
            data={data}
            tickets={tickets}
            categories={categories}
            pending={pending}
            canCreate={data.workTypes.length > 0}
            onNewTicket={(category: PosCategory) => setTicketTarget({ kind: 'create', categoryId: category.id })}
            onOpenTicket={(ticket: PosTicket) => setTicketTarget({ kind: 'edit', ticket })}
            onMoveTicket={(ticket: PosTicket, stage: PosStage) => void board.moveTicket(ticket, stage.id)}
            onCustomize={() => setCustomizeTab('board')}
          />
        </>
      ) : null}

      {data && liveTarget ? (
        <TicketDialog
          key={liveTarget.kind === 'edit' ? liveTarget.ticket.id : 'new'}
          target={liveTarget}
          data={data}
          saving={pending.has(liveTarget.kind === 'edit' ? `ticket:${liveTarget.ticket.id}` : 'ticket:new')}
          deleting={liveTarget.kind === 'edit' && pending.has(`ticket:${liveTarget.ticket.id}`)}
          onClose={() => setTicketTarget(null)}
          onSave={(input) => (liveTarget.kind === 'edit' ? board.saveTicket(liveTarget.ticket, input) : board.createTicket(input))}
          onDelete={liveTarget.kind === 'edit' ? () => board.removeTicket(liveTarget.ticket) : undefined}
          onCustomize={() => setCustomizeTab('fields')}
        />
      ) : null}

      {data && customizeTab ? (
        <CustomizeDialog tab={customizeTab} onTab={setCustomizeTab} onClose={() => setCustomizeTab(null)} data={data} board={board} />
      ) : null}

      <NoticeStack notices={board.notices} onDismiss={board.dismissNotice} />
    </div>
  )
}

