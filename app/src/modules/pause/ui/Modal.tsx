import type { ReactNode } from 'react'
import * as Dialog from '@radix-ui/react-dialog'
import { X } from 'lucide-react'
import { cn } from '@/lib/utils'

/** The one dialog shell Pause uses: same look as the app's ConfirmDialog, sized for forms. */
export function Modal({
  open,
  onClose,
  title,
  description,
  eyebrow,
  wide,
  footer,
  children,
}: {
  open: boolean
  onClose: () => void
  title: string
  description?: string
  eyebrow?: string
  wide?: boolean
  footer?: ReactNode
  children: ReactNode
}) {
  return (
    <Dialog.Root open={open} onOpenChange={(next) => !next && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/45" />
        <Dialog.Content
          className={cn(
            'fixed left-1/2 top-1/2 z-50 flex max-h-[calc(100dvh-32px)] -translate-x-1/2 -translate-y-1/2 flex-col rounded-lg bg-surface shadow-elevation-2 focus:outline-none',
            wide ? 'w-[min(760px,calc(100vw-16px))]' : 'w-[min(520px,calc(100vw-16px))]',
          )}
        >
          <header className="flex items-start justify-between gap-md border-b border-line-soft px-lg py-md">
            <div className="min-w-0">
              {eyebrow ? <p className="text-caption font-semibold tracking-tag text-ink-dim">{eyebrow}</p> : null}
              <Dialog.Title className="text-h1-sm font-semibold text-ink">{title}</Dialog.Title>
              {description ? (
                <Dialog.Description className="mt-xs text-caption text-ink-dim">{description}</Dialog.Description>
              ) : (
                <Dialog.Description className="sr-only">{title}</Dialog.Description>
              )}
            </div>
            <Dialog.Close
              aria-label="Close"
              className="flex size-control shrink-0 items-center justify-center rounded-md text-ink-dim transition-colors hover:bg-ink/10 hover:text-ink"
            >
              <X aria-hidden="true" className="size-[18px]" />
            </Dialog.Close>
          </header>
          <div className="min-h-0 flex-1 overflow-y-auto px-lg py-lg">{children}</div>
          {footer ? <footer className="flex items-center gap-sm border-t border-line-soft px-lg py-md">{footer}</footer> : null}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
