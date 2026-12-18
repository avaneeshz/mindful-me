import { AnimatePresence, motion } from 'motion/react'
import { CheckCircle2, CircleAlert, X } from 'lucide-react'
import { useStore } from '@/lumen/lib/store'
import { useWriteFailures } from '@/state/useWriteFailures'
import { dismissWriteFailure, MAX_WRITE_FAILURES, retryAllWriteFailures } from '@/state/writeFailures'

export function Toaster() {
  const { toasts, dismissToast } = useStore()
  const failures = useWriteFailures()
  const hidden = failures.length - MAX_WRITE_FAILURES
  const canRetryAll = failures.some((f) => f.retry)
  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed inset-x-0 bottom-[calc(96px+env(safe-area-inset-bottom))] z-40 flex flex-col items-center gap-2 px-4 md:bottom-8"
    >
      <AnimatePresence initial={false}>
        {/* Changes that didn't save. They stay until retried or closed, so none is missed. */}
        {failures.slice(0, MAX_WRITE_FAILURES).map((f) => (
          <motion.div
            key={f.id}
            layout
            role="alert"
            initial={{ opacity: 0, y: 12, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 6, scale: 0.98 }}
            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
            className="pointer-events-auto flex w-full max-w-[380px] items-start gap-3 rounded-2xl border border-line/10 bg-surface-3/95 py-2.5 pl-4 pr-1.5 shadow-raised backdrop-blur"
          >
            <CircleAlert className="mt-0.5 h-4 w-4 shrink-0 text-danger" />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium text-ink">{f.title}</p>
              <p className="mt-0.5 text-xs text-ink-muted">{f.reason}</p>
            </div>
            {f.retry ? (
              <button
                type="button"
                onClick={() => {
                  dismissWriteFailure(f.id)
                  f.retry?.()
                }}
                className="h-9 shrink-0 rounded-full px-3 text-sm font-medium text-accent-ink transition-colors hover:bg-white/[0.06]"
              >
                Retry
              </button>
            ) : null}
            <button
              type="button"
              aria-label="Dismiss"
              onClick={() => dismissWriteFailure(f.id)}
              className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-ink-faint transition-colors hover:bg-white/[0.06] hover:text-ink"
            >
              <X className="h-4 w-4" />
            </button>
          </motion.div>
        ))}
        {hidden > 0 ? (
          <motion.div
            key="write-failures-more"
            layout
            role="status"
            initial={{ opacity: 0, y: 12, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 6, scale: 0.98 }}
            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
            className="pointer-events-auto flex w-full max-w-[380px] items-center gap-3 rounded-2xl border border-line/10 bg-surface-3/95 py-1.5 pl-4 pr-1.5 shadow-raised backdrop-blur"
          >
            <p className="min-w-0 flex-1 text-xs text-ink-muted">
              {hidden} more {hidden === 1 ? 'change' : 'changes'} didn’t save.
            </p>
            {canRetryAll ? (
              <button
                type="button"
                onClick={retryAllWriteFailures}
                className="h-9 shrink-0 rounded-full px-3 text-sm font-medium text-accent-ink transition-colors hover:bg-white/[0.06]"
              >
                Retry all
              </button>
            ) : null}
          </motion.div>
        ) : null}
        {toasts.map((t) => (
          <motion.div
            key={t.id}
            layout
            initial={{ opacity: 0, y: 12, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 6, scale: 0.98 }}
            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
            className="pointer-events-auto flex min-h-12 w-full max-w-[380px] items-center gap-3 rounded-full border border-line/10 bg-surface-3/95 py-1.5 pl-4 pr-1.5 shadow-raised backdrop-blur"
          >
            <CheckCircle2 className="h-4 w-4 shrink-0 text-mint" />
            <span className="flex-1 truncate text-sm text-ink">{t.message}</span>
            {t.action ? (
              <button
                type="button"
                onClick={() => {
                  t.action!.run()
                  dismissToast(t.id)
                }}
                className="h-9 rounded-full px-4 text-sm font-medium text-accent-ink transition-colors hover:bg-white/[0.06]"
              >
                {t.action.label}
              </button>
            ) : (
              <span className="w-2" />
            )}
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  )
}
