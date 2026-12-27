import type { ReactNode } from 'react'

/** One row of a small action menu (the long-press / right-click menus). */
export function MenuItem({
  icon,
  detail,
  disabled = false,
  onSelect,
  children,
}: {
  icon: ReactNode
  /** What it acts on, dim at the end of the row: "3 buttons". */
  detail?: string | null
  disabled?: boolean
  onSelect: () => void
  children: ReactNode
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onSelect}
      className="flex min-h-[40px] items-center gap-sm rounded-sm px-sm text-left text-note font-semibold text-ink hover:bg-ink/5 focus-visible:bg-ink/5 focus-visible:outline-none disabled:pointer-events-none disabled:opacity-40"
    >
      {icon}
      <span className="min-w-0 flex-1">{children}</span>
      {detail && <span className="shrink-0 text-caption font-medium text-ink-dim">{detail}</span>}
    </button>
  )
}
