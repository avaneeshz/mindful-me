import { useState } from 'react'
import { Download, Loader2 } from 'lucide-react'
import { chipVariants } from '@/components/ui/chip'
import type { ActivityList } from '@/domain/types'
import { DownloadFramesDialogView } from '@/components/DownloadFramesDialog'
import { frameDisplayName } from '@/domain/frameNames'
import {
  initialFrameSelection,
  orderedFrames,
  selectAllFrames,
  toggleFrame,
  areAllFramesSelected,
  type FrameSelection,
} from '@/domain/frameSelection'
import { FRAME_COUNT, getFrame } from '@/lib/frame'
import { cn } from '@/lib/utils'
import { useDayExport } from '@/state/useDayExport'
import { useFrameNames } from '@/state/useFrameNames'

/**
 * The pure, prop-driven render for the header's download control — split out
 * from `DownloadDayButton` below purely so its busy/disabled/error states can
 * be exercised directly in a test via `renderToStaticMarkup` (this project's
 * existing testing convention — see `HeaderBar.test.tsx`/`SyncStatusPill.tsx`
 * — has no jsdom/event-simulation available, so a stateful component's own
 * transitions can't be driven by a click; a presentational component takes
 * the state as props instead).
 */
export function DownloadDayButtonView({
  pending,
  error,
  onDownload,
}: {
  pending: boolean
  error: string | null
  onDownload: () => void
}) {
  return (
    <div className="relative">
      <button
        type="button"
        aria-label={pending ? "Downloading this day's data…" : "Download this day's data as a PDF"}
        aria-busy={pending}
        disabled={pending}
        onClick={onDownload}
        className={cn(
          chipVariants({ tone: 'surface', size: 'sm', interactive: true }),
          'aspect-square px-0 disabled:pointer-events-none disabled:opacity-40',
        )}
      >
        {pending ? (
          <Loader2 aria-hidden="true" className="size-[14px] animate-spin" />
        ) : (
          <Download aria-hidden="true" className="size-[14px] text-ink-dim" />
        )}
      </button>

      {error && (
        <p
          role="alert"
          className="absolute right-0 top-[calc(100%+8px)] z-30 w-[220px] rounded-md border border-line bg-surface px-md py-sm text-caption font-semibold text-ink shadow-elevation-2"
        >
          {error}
        </p>
      )}
    </div>
  )
}

/**
 * Header control (row 1) — opens a pop-up to pick which frames to include, then downloads the viewed
 * calendar day as one PDF (`state/useDayExport.ts`). The frame on screen is ticked to begin with.
 */
export function DownloadDayButton({
  viewedDate,
  activities,
}: {
  viewedDate: Date
  /** The board for the viewed day (`state.activities`) — already scoped to this calendar day, see `domain/dayExport.ts`. */
  activities: ActivityList
}) {
  const [open, setOpen] = useState(false)
  const [selection, setSelection] = useState<FrameSelection>(() => initialFrameSelection(getFrame()))
  const { pending, error, download } = useDayExport(viewedDate, activities)
  const { names } = useFrameNames()

  function openDialog() {
    setSelection(initialFrameSelection(getFrame()))
    setOpen(true)
  }

  async function handleDownload() {
    if (await download(orderedFrames(selection))) setOpen(false)
  }

  return (
    <>
      <DownloadDayButtonView pending={pending && !open} error={error && !open ? error : null} onDownload={openDialog} />
      <DownloadFramesDialogView
        open={open}
        frameCount={FRAME_COUNT}
        frameNames={(frame) => frameDisplayName(frame, names)}
        selection={selection}
        pending={pending}
        error={error}
        onToggleFrame={(frame) => setSelection((current) => toggleFrame(current, frame))}
        onToggleAll={() =>
          setSelection((current) =>
            areAllFramesSelected(current, FRAME_COUNT) ? new Set<number>() : selectAllFrames(FRAME_COUNT),
          )
        }
        onDownload={() => void handleDownload()}
        onClose={() => setOpen(false)}
      />
    </>
  )
}
