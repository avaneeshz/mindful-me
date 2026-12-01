import { useState } from 'react'
import { AlertTriangle, ChevronDown, X } from 'lucide-react'
import type { PauseNotice } from '../data/usePauseBoard'

/**
 * Every failure lands here and stays until dismissed — a failed save must never
 * fade away unseen. Fixed to the bottom so it is visible over a dialog too.
 */
export function NoticeStack({ notices, onDismiss }: { notices: PauseNotice[]; onDismiss: (id: number) => void }) {
  if (notices.length === 0) return null
  return (
    <div
      role="region"
      aria-label="Errors"
      className="pointer-events-none fixed inset-x-0 bottom-lg z-[60] flex flex-col items-center gap-sm px-lg"
    >
      {notices.map((notice) => (
        <Notice key={notice.id} notice={notice} onDismiss={() => onDismiss(notice.id)} />
      ))}
    </div>
  )
}

function Notice({ notice, onDismiss }: { notice: PauseNotice; onDismiss: () => void }) {
  const [open, setOpen] = useState(false)
  return (
    <div
      role="alert"
      className="pointer-events-auto w-[min(520px,100%)] rounded-md border border-ink bg-surface p-md shadow-elevation-2"
    >
      <div className="flex items-start gap-md">
        <AlertTriangle aria-hidden="true" className="mt-[2px] size-[18px] shrink-0 text-ink" />
        <div className="min-w-0 flex-1">
          <p className="text-body font-semibold text-ink">{notice.title}</p>
          <p className="mt-xs text-body text-ink-dim">{notice.message}</p>
          {notice.detail ? (
            <>
              <button
                type="button"
                aria-expanded={open}
                onClick={() => setOpen((v) => !v)}
                className="mt-sm flex items-center gap-xs text-caption font-semibold text-ink-dim hover:text-ink"
              >
                Technical details
                <ChevronDown aria-hidden="true" className={`size-[14px] transition-transform ${open ? 'rotate-180' : ''}`} />
              </button>
              {open ? (
                <p className="mt-xs break-words rounded-sm bg-ink/[0.06] p-sm font-mono text-caption text-ink-dim">{notice.detail}</p>
              ) : null}
            </>
          ) : null}
        </div>
        <button
          type="button"
          aria-label="Dismiss error"
          onClick={onDismiss}
          className="flex size-[32px] shrink-0 items-center justify-center rounded-sm text-ink-dim hover:bg-ink/10 hover:text-ink"
        >
          <X aria-hidden="true" className="size-[16px]" />
        </button>
      </div>
    </div>
  )
}
