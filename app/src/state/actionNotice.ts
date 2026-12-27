/**
 * The one message that follows a copy, paste, move or reorder: what happened, and a way back. Only
 * the latest is kept, so Undo always means the last thing done. No React in here.
 */
export interface ActionNotice {
  id: number
  text: string
  /** Puts it back. Resolves with a sentence when something could not be put back, null when all was. */
  undo?: () => Promise<string | null>
}

let current: ActionNotice | null = null
let nextId = 1
const listeners = new Set<() => void>()

function emit(next: ActionNotice | null): void {
  current = next
  for (const listener of listeners) listener()
}

export function showNotice(text: string, undo?: ActionNotice['undo']): void {
  emit({ id: nextId++, text, undo })
}

/** Closes the notice with this id; a newer one stays. */
export function dismissNotice(id: number): void {
  if (current?.id === id) emit(null)
}

export async function undoNotice(): Promise<void> {
  const undo = current?.undo
  if (!undo) return
  // Taken off first, so a second press cannot undo it twice.
  emit({ id: nextId++, text: 'Undoing…' })
  const mine = current!.id
  const problem = await undo().catch(() => 'That couldn’t be undone. Check your connection.')
  // Something newer may have happened meanwhile: its own message stays.
  if (current === null || current.id === mine) showNotice(problem ?? 'Undone.')
}

export function getNotice(): ActionNotice | null {
  return current
}

export function subscribeNotice(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}
