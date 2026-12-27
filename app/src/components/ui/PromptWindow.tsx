import type { ReactNode } from 'react'
import * as Dialog from '@radix-ui/react-dialog'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { Button } from '@/components/ui/button'

/** The small window a "where to?" or "are you sure?" question about a move appears in, above whatever is open. */
export function PromptWindow({ open, onCancel, children }: { open: boolean; onCancel: () => void; children: ReactNode }) {
  return (
    <Dialog.Root open={open} onOpenChange={(next) => !next && onCancel()}>
      {/* A portal: it is asked for from inside other windows, whose transform would trap a fixed box. */}
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[65] bg-black/45" />
        <Dialog.Content
          aria-describedby={undefined}
          className="fixed left-1/2 top-1/2 z-[65] flex max-h-[85vh] w-[min(480px,92vw)] -translate-x-1/2 -translate-y-1/2 flex-col gap-md overflow-y-auto rounded-lg bg-surface p-lg shadow-elevation-2 focus:outline-none"
        >
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

export interface Destination {
  id: string
  label: string
  icon?: ReactNode
  /** One dim word after the name, e.g. "Form". */
  hint?: string
  /** Choosing it looks inside instead of settling on it. */
  opens?: boolean
}

/** The places to choose a destination from. Lives in a `PromptWindow`, which it names. */
export function DestinationChooser({
  title,
  destinations,
  note,
  back,
  here,
  onChoose,
  onCancel,
}: {
  title: string
  destinations: readonly Destination[]
  note?: string
  /** When looking inside a place: the way out of it, and settling on the place itself (no `onSelect`: it is there already). */
  back?: { label: string; onSelect: () => void }
  here?: { label: string; onSelect?: () => void }
  onChoose: (id: string) => void
  onCancel: () => void
}) {
  return (
    <>
      <div className="flex items-center justify-between gap-md">
        <Dialog.Title className="min-w-0 text-h1-sm font-semibold text-ink">{title}</Dialog.Title>
        <Button type="button" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      </div>
      {back && (
        <Button type="button" variant="outline" size="inline" className="max-w-full gap-xs self-start px-sm py-xs text-caption" onClick={back.onSelect}>
          <ChevronLeft aria-hidden="true" className="size-[14px] shrink-0" />
          <span className="truncate">{back.label}</span>
        </Button>
      )}
      {here && (
        <Button type="button" disabled={!here.onSelect} onClick={here.onSelect}>
          <span className="truncate">{here.label}</span>
        </Button>
      )}
      {here && destinations.length > 0 && <p className="text-caption text-ink-dim">Or put it inside one of these:</p>}
      {destinations.length === 0 && !here && <p className="text-caption text-ink-dim">There is nowhere else to put it.</p>}
      <ul className="flex flex-wrap gap-sm">
        {destinations.map((place) => (
          <li key={place.id}>
            <button
              type="button"
              onClick={() => onChoose(place.id)}
              className="flex min-h-[44px] items-center gap-sm rounded-md border border-line bg-bg px-md text-note font-semibold text-ink transition-colors hover:border-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
            >
              {place.icon}
              <span className="max-w-[160px] truncate">{place.label}</span>
              {place.opens && <ChevronRight aria-hidden="true" className="size-[14px] shrink-0 text-ink-dim" />}
              {place.hint && <span className="font-medium text-ink-dim">{place.hint}</span>}
            </button>
          </li>
        ))}
      </ul>
      {note && <p className="text-caption text-ink-dim">{note}</p>}
    </>
  )
}
