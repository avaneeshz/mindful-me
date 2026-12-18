import type { ReactNode } from 'react'

/** One row of a small action menu (the long-press / right-click menus). */
export function MenuItem({ icon, onSelect, children }: { icon: ReactNode; onSelect: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onSelect}
      className="flex min-h-[40px] items-center gap-sm rounded-sm px-sm text-left text-note font-semibold text-ink hover:bg-ink/5"
    >
      {icon}
      {children}
    </button>
  )
}
