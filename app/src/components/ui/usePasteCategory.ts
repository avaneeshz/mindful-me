import { useState } from 'react'

/** Shows which category a paste will go into, without moving anything. */
export const pasteTargetClass = 'rounded-sm bg-surface-2 shadow-[0_0_0_6px_var(--surface-2)]'

/**
 * Which category a paste goes into: the last one clicked, tapped or focused — anywhere in it, its
 * heading and empty space included — else the first. Spread `categoryProps(id)` on each category.
 */
export function usePasteCategory(categoryIds: readonly string[]) {
  const [chosen, setChosen] = useState<string | null>(null)
  const current = chosen !== null && categoryIds.includes(chosen) ? chosen : null
  return {
    pasteTargetId: current ?? categoryIds[0] ?? null,
    setPasteTarget: setChosen,
    categoryProps: (id: string) => ({
      onPointerDownCapture: () => setChosen(id),
      onFocusCapture: () => setChosen(id),
    }),
  }
}
