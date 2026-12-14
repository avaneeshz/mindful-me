/**
 * What "Copy" remembers for activities: which activities, and the frame they were copied in (a
 * paste in another frame still finds them, because the copy happens on the server by id).
 * Pure — the browser storage behind it lives in `lib/clipboardStore.ts`.
 */
export interface ActivityClipboard {
  kind: 'activities'
  frame: number
  /** Activity ids, in the order they were selected. */
  ids: string[]
}

export function makeActivityClipboard(frame: number, ids: readonly string[]): ActivityClipboard | null {
  const unique = [...new Set(ids)]
  return unique.length === 0 ? null : { kind: 'activities', frame, ids: unique }
}

/** Reads a stored value defensively: anything that isn't a well-formed activity clipboard is "nothing copied". */
export function parseActivityClipboard(value: unknown): ActivityClipboard | null {
  if (!value || typeof value !== 'object') return null
  const v = value as Record<string, unknown>
  if (v.kind !== 'activities' || typeof v.frame !== 'number' || !Array.isArray(v.ids)) return null
  const ids = v.ids.filter((id): id is string => typeof id === 'string' && id.length > 0)
  return makeActivityClipboard(v.frame, ids)
}

/** "1 activity" / "3 activities". */
export function describeActivityCount(count: number): string {
  return `${count} ${count === 1 ? 'activity' : 'activities'}`
}

/**
 * What a copy or move of `count` activities into a tile reports back, e.g.
 * "Copied 2 activities to Work." Names the failure instead when none landed.
 */
export function describeTransferResult(
  verb: 'copied' | 'moved',
  done: number,
  total: number,
  tileLabel: string,
  error: string | null,
): string {
  if (done === 0) return error ?? `Nothing was ${verb}.`
  const base = `${verb === 'copied' ? 'Copied' : 'Moved'} ${describeActivityCount(done)} to ${tileLabel}.`
  return done < total && error ? `${base} ${error}` : base
}
