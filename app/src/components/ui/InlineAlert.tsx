import { X } from 'lucide-react'

/** A refused or failed change, shown where it happened until it is dismissed. */
export function InlineAlert({ message, onDismiss }: { message: string; onDismiss: () => void }) {
  return (
    <div
      role="alert"
      className="flex items-start justify-between gap-md rounded-md border border-ink bg-ink/10 px-md py-sm text-caption font-semibold text-ink"
    >
      <span>{message}</span>
      <button
        type="button"
        onClick={onDismiss}
        aria-label="Dismiss"
        className="shrink-0 rounded-sm p-[2px] text-ink-dim transition-colors hover:text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink"
      >
        <X aria-hidden="true" className="size-[14px]" />
      </button>
    </div>
  )
}
