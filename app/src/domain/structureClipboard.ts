/**
 * What "Copy" remembers for header buttons and state tiles: which ones, and the frame they were
 * copied in (a paste in another frame still finds them, because the copy happens on the server by
 * id). Pure — the browser storage behind it lives in `lib/structureClipboardStore.ts`.
 */
export type StructureClipboard =
  | { kind: 'header-buttons'; frame: number; ids: string[] }
  | { kind: 'state-tiles'; frame: number; cards: number[] }

export function makeHeaderButtonClipboard(frame: number, ids: readonly string[]): StructureClipboard | null {
  const unique = [...new Set(ids)]
  return unique.length === 0 ? null : { kind: 'header-buttons', frame, ids: unique }
}

export function makeStateTileClipboard(frame: number, cards: readonly number[]): StructureClipboard | null {
  const unique = [...new Set(cards)]
  return unique.length === 0 ? null : { kind: 'state-tiles', frame, cards: unique }
}

/** Reads a stored value defensively: anything that isn't a well-formed clipboard is "nothing copied". */
export function parseStructureClipboard(value: unknown): StructureClipboard | null {
  if (!value || typeof value !== 'object') return null
  const v = value as Record<string, unknown>
  if (typeof v.frame !== 'number' || !Number.isInteger(v.frame) || v.frame < 1 || v.frame > 4) return null
  if (v.kind === 'header-buttons' && Array.isArray(v.ids)) {
    return makeHeaderButtonClipboard(v.frame, v.ids.filter((id): id is string => typeof id === 'string' && id.length > 0))
  }
  if (v.kind === 'state-tiles' && Array.isArray(v.cards)) {
    return makeStateTileClipboard(
      v.frame,
      v.cards.filter((c): c is number => typeof c === 'number' && Number.isInteger(c) && c >= 1 && c <= 498),
    )
  }
  return null
}

export function describeStructureCount(kind: StructureClipboard['kind'], count: number): string {
  if (kind === 'header-buttons') return `${count} ${count === 1 ? 'button' : 'buttons'}`
  return `${count} ${count === 1 ? 'state tile' : 'state tiles'}`
}

/** "Copied 2 buttons." / "Copied 1 of 3 buttons. <error>" / the error alone when none landed. */
export function describeStructureResult(
  kind: StructureClipboard['kind'],
  done: number,
  total: number,
  error: string | null,
): string {
  if (done === 0) return error ?? 'Nothing was copied.'
  const base = `Copied ${describeStructureCount(kind, done)}.`
  return done < total && error ? `${base} ${error}` : base
}
