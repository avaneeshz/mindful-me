import { useEffect, useState } from 'react'
import { Undo2, X } from 'lucide-react'
import { isTypingTarget } from '@/components/ui/useCopyPasteKeys'
import { dismissNotice, undoNotice } from '@/state/actionNotice'
import { useActionNotice } from '@/state/useActionNotice'

/** Long enough to read it and reach for Undo. */
const VISIBLE_MS = 9000

/**
 * What the last copy, paste or move did, with Undo: one place for every section, above any open
 * window. It waits while the pointer or focus is on it. Ctrl/Cmd + Z does the same as Undo, which
 * is also the way to it from the keyboard while a window holds the focus.
 */
export function ActionNoticeBar() {
  const notice = useActionNotice()
  const [paused, setPaused] = useState(false)
  const id = notice?.id
  const canUndo = !!notice?.undo

  // A new message starts its own time, even if the last one closed under the pointer.
  useEffect(() => setPaused(false), [id])

  useEffect(() => {
    if (id === undefined || paused) return
    const timer = setTimeout(() => dismissNotice(id), VISIBLE_MS)
    return () => clearTimeout(timer)
  }, [id, paused])

  useEffect(() => {
    if (!canUndo) return
    function onKeyDown(event: KeyboardEvent) {
      if (!(event.ctrlKey || event.metaKey) || event.shiftKey || event.altKey || event.repeat) return
      if (event.key.toLowerCase() !== 'z' || isTypingTarget(event.target)) return
      event.preventDefault()
      void undoNotice()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [canUndo])

  const button =
    'flex min-h-[36px] shrink-0 items-center gap-xs rounded-sm px-md text-body font-semibold text-inv-ink underline-offset-2 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-inv-ink'
  return (
    // Always present, so a screen reader hears the text arrive; empty it takes no space.
    <div role="status" aria-live="polite" className="flex w-full justify-center">
      {notice && (
        <div
          data-action-notice=""
          onMouseEnter={() => setPaused(true)}
          onMouseLeave={() => setPaused(false)}
          onFocus={() => setPaused(true)}
          onBlur={() => setPaused(false)}
          // A press here is not a press outside the open window or the selected items.
          onPointerDown={(event) => event.stopPropagation()}
          className="pointer-events-auto flex max-w-[min(560px,100%)] items-center gap-sm rounded-md bg-inv-bg py-xs pl-lg pr-xs text-inv-ink shadow-elevation-2"
        >
          <p className="min-w-0 flex-1 py-xs text-body">{notice.text}</p>
          {canUndo && (
            <button type="button" className={button} onClick={() => void undoNotice()}>
              <Undo2 aria-hidden="true" className="size-[16px]" />
              Undo
            </button>
          )}
          <button type="button" aria-label="Dismiss" className={`${button} !px-sm`} onClick={() => dismissNotice(notice.id)}>
            <X aria-hidden="true" className="size-[16px]" />
          </button>
        </div>
      )}
    </div>
  )
}
