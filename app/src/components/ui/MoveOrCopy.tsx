import { useState, type ReactNode } from 'react'
import * as Dialog from '@radix-ui/react-dialog'
import { Button } from '@/components/ui/button'
import type { TransferMode } from '@/domain/dropTargets'

/** The small window every "where to?" / "move or copy?" question appears in, above whatever is open. */
export function PromptWindow({ open, onCancel, children }: { open: boolean; onCancel: () => void; children: ReactNode }) {
  return (
    <Dialog.Root open={open} onOpenChange={(next) => !next && onCancel()}>
      {/* A portal: it is asked for from inside other windows, whose transform would trap a fixed box. */}
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[70] bg-black/45" />
        <Dialog.Content
          aria-describedby={undefined}
          className="fixed left-1/2 top-1/2 z-[70] flex max-h-[85vh] w-[min(480px,92vw)] -translate-x-1/2 -translate-y-1/2 flex-col gap-md overflow-y-auto rounded-lg bg-surface p-lg shadow-elevation-2 focus:outline-none"
        >
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

/** "Move or copy?" Header buttons and state tiles can bring their log data (`offerLog`). Lives in a `PromptWindow`. */
export function MoveOrCopy({
  title,
  note,
  busy,
  offerLog = false,
  onAnswer,
  onCancel,
}: {
  title: string
  note?: string
  busy: boolean
  offerLog?: boolean
  onAnswer: (mode: TransferMode, withLog: boolean) => void
  onCancel: () => void
}) {
  const [withLog, setWithLog] = useState(false)
  return (
    <>
      <Dialog.Title className="text-h1-sm font-semibold text-ink">{title}</Dialog.Title>
      {note && <p className="text-body text-ink-dim">{note}</p>}
      {offerLog && (
        <label className="flex min-h-[44px] items-center gap-sm text-body text-ink">
          <input type="checkbox" checked={withLog} onChange={(event) => setWithLog(event.target.checked)} className="size-[18px] accent-[var(--ink)]" />
          Include log data in the copy
        </label>
      )}
      <div className="flex flex-wrap items-center justify-end gap-sm">
        <Button type="button" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="button" variant="outline" onClick={() => onAnswer('copy', withLog)} disabled={busy}>
          Copy
        </Button>
        <Button type="button" onClick={() => onAnswer('move', false)} disabled={busy}>
          Move
        </Button>
      </div>
    </>
  )
}

