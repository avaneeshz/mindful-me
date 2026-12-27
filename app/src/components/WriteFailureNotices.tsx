import { ActionNoticeBar } from '@/components/ActionNoticeBar'
import { AnimatePresence, motion } from 'motion/react'
import { CircleAlert, X } from 'lucide-react'
import { useWriteFailures } from '@/state/useWriteFailures'
import { dismissWriteFailure, MAX_WRITE_FAILURES, retryAllWriteFailures } from '@/state/writeFailures'

/**
 * One notice for each change that didn't save: what failed, why, and a Retry
 * where trying again can help. A notice stays until the user retries or closes
 * it, so a failure is never missed. The message of the last copy, paste or move
 * (`ActionNoticeBar`) sits below them, in the same place. Mounted once, near the root.
 */
export function WriteFailureNotices() {
  const failures = useWriteFailures()
  const hidden = failures.length - MAX_WRITE_FAILURES
  const canRetryAll = failures.some((f) => f.retry)
  return (
    <div
      aria-live="assertive"
      className="pointer-events-none fixed inset-x-0 bottom-[calc(16px+env(safe-area-inset-bottom))] z-[70] flex flex-col items-center gap-sm px-lg"
    >
      <AnimatePresence initial={false}>
        {failures.slice(0, MAX_WRITE_FAILURES).map((failure) => (
          <motion.div
            key={failure.id}
            layout
            role="alert"
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 6 }}
            transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
            className="pointer-events-auto flex w-full max-w-[440px] items-start gap-md rounded-md border border-line bg-surface p-md shadow-elevation-2"
          >
            <CircleAlert aria-hidden="true" className="mt-[2px] size-[18px] shrink-0 text-status-error" />
            <div className="min-w-0 flex-1">
              <p className="text-body font-semibold text-ink">{failure.title}</p>
              <p className="mt-xs text-caption text-ink-dim">{failure.reason}</p>
            </div>
            {failure.retry ? (
              <button
                type="button"
                onClick={() => {
                  dismissWriteFailure(failure.id)
                  failure.retry?.()
                }}
                className="h-[32px] shrink-0 rounded-sm px-md text-caption font-semibold text-ink hover:bg-bg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink"
              >
                Retry
              </button>
            ) : null}
            <button
              type="button"
              aria-label="Dismiss"
              onClick={() => dismissWriteFailure(failure.id)}
              className="grid size-[32px] shrink-0 place-items-center rounded-sm text-ink-dim hover:bg-bg hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink"
            >
              <X aria-hidden="true" className="size-[16px]" />
            </button>
          </motion.div>
        ))}
      </AnimatePresence>
      {hidden > 0 ? (
        <div
          role="status"
          className="pointer-events-auto flex w-full max-w-[440px] items-center gap-md rounded-md border border-line bg-surface px-md py-sm shadow-elevation-2"
        >
          <p className="min-w-0 flex-1 text-caption text-ink-dim">
            {hidden} more {hidden === 1 ? 'change' : 'changes'} didn’t save.
          </p>
          {canRetryAll ? (
            <button
              type="button"
              onClick={retryAllWriteFailures}
              className="h-[32px] shrink-0 rounded-sm px-md text-caption font-semibold text-ink hover:bg-bg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink"
            >
              Retry all
            </button>
          ) : null}
        </div>
      ) : null}
      <ActionNoticeBar />
    </div>
  )
}
