import { useState } from 'react'

/** Shows where a paste will go, without moving anything. */
export const pasteTargetClass = 'rounded-sm bg-surface-2 shadow-[0_0_0_6px_var(--surface-2)]'

/**
 * Where a paste goes: the place (a category, a main tile) last clicked, tapped or focused — anywhere
 * in it, its heading and empty space included. Until one is clicked there is none, unless there is
 * only one place to choose. Spread `targetProps(id)` on each place.
 */
export function usePasteTarget(ids: readonly string[]) {
  const [chosen, setChosen] = useState<string | null>(null)
  return {
    targetId: chosen !== null && ids.includes(chosen) ? chosen : ids.length === 1 ? ids[0]! : null,
    targetProps: (id: string) => ({
      onPointerDownCapture: () => setChosen(id),
      onFocusCapture: () => setChosen(id),
    }),
  }
}
