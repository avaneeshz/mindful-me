import { useId } from 'react'
import * as Dialog from '@radix-ui/react-dialog'
import { Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { defaultFrameName } from '@/domain/frameNames'
import { areAllFramesSelected, canDownloadFrames, type FrameSelection } from '@/domain/frameSelection'

/**
 * The pop-up behind the header's download button: which frames go into the PDF. Presentational —
 * `DownloadDayButton` owns the selection and the download.
 */
export function DownloadFramesDialogView({
  open,
  frameCount,
  frameNames,
  selection,
  pending,
  error = null,
  onToggleFrame,
  onToggleAll,
  onDownload,
  onClose,
}: {
  open: boolean
  frameCount: number
  /** Display name per frame number (the user's own, or the default). */
  frameNames: (frame: number) => string
  selection: FrameSelection
  pending: boolean
  /** Why the last attempt failed, if it did. */
  error?: string | null
  onToggleFrame: (frame: number) => void
  onToggleAll: () => void
  onDownload: () => void
  onClose: () => void
}) {
  const titleId = useId()
  const frames = Array.from({ length: frameCount }, (_, i) => i + 1)
  const allSelected = areAllFramesSelected(selection, frameCount)
  const canDownload = canDownloadFrames(selection) && !pending

  return (
    <Dialog.Root open={open} onOpenChange={(next) => !next && !pending && onClose()}>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/45" />
        <Dialog.Content
          aria-labelledby={titleId}
          className="fixed left-1/2 top-1/2 z-50 flex w-[min(400px,92vw)] -translate-x-1/2 -translate-y-1/2 flex-col gap-md rounded-lg bg-surface p-lg shadow-elevation-2 focus:outline-none"
        >
          <Dialog.Title id={titleId} className="text-h1-sm font-semibold text-ink">
            Download PDF
          </Dialog.Title>
          <Dialog.Description className="text-body text-ink-dim">
            Choose the frames to include. Each frame starts on its own page.
          </Dialog.Description>

          <fieldset className="flex flex-col gap-xs">
            <legend className="sr-only">Frames to include</legend>
            <label className="flex min-h-[44px] cursor-pointer items-center gap-md rounded-md px-sm text-body font-semibold text-ink hover:bg-ink/5">
              <input
                type="checkbox"
                className="size-[18px] accent-[var(--ink)]"
                checked={allSelected}
                disabled={pending}
                onChange={onToggleAll}
              />
              Select all
            </label>
            <div className="mx-sm h-px bg-line-soft" aria-hidden="true" />
            {frames.map((frame) => (
              <label
                key={frame}
                className="flex min-h-[44px] cursor-pointer items-center gap-md rounded-md px-sm text-body text-ink hover:bg-ink/5"
              >
                <input
                  type="checkbox"
                  className="size-[18px] accent-[var(--ink)]"
                  checked={selection.has(frame)}
                  disabled={pending}
                  onChange={() => onToggleFrame(frame)}
                />
                <span className="min-w-0 flex-1 truncate">{frameNames(frame)}</span>
                {frameNames(frame) !== defaultFrameName(frame) && (
                  <span className="text-caption text-ink-dim">{defaultFrameName(frame)}</span>
                )}
              </label>
            ))}
          </fieldset>

          {!canDownloadFrames(selection) && (
            <p className="text-caption text-ink-dim">Tick at least one frame to download.</p>
          )}

          {error && (
            <p role="alert" className="text-caption font-semibold text-ink">
              {error}
            </p>
          )}

          <div className="flex items-center justify-end gap-sm">
            <Button type="button" variant="ghost" disabled={pending} onClick={onClose}>
              Cancel
            </Button>
            <Button type="button" disabled={!canDownload} aria-busy={pending} onClick={onDownload}>
              {pending && <Loader2 aria-hidden="true" className="mr-xs size-[14px] animate-spin" />}
              {pending ? 'Preparing…' : 'Download'}
            </Button>
          </div>
        </Dialog.Content>
    </Dialog.Root>
  )
}
