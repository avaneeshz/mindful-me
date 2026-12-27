/** The words every copy, paste and move uses, so all of them read the same. */

export type TransferNoun = 'activity' | 'subtype' | 'tile' | 'button' | 'state tile'

const PLURAL: Record<TransferNoun, string> = { activity: 'activities', subtype: 'subtypes', tile: 'tiles', button: 'buttons', 'state tile': 'state tiles' }

/** "1 activity" / "3 activities". */
export function countOf(count: number, noun: TransferNoun): string {
  return `${count} ${count === 1 ? noun : PLURAL[noun]}`
}

/** The item's own name when there is one and it is known, otherwise how many. */
export function describeItems(names: readonly (string | undefined)[], noun: TransferNoun): string {
  return (names.length === 1 && names[0]) || countOf(names.length, noun)
}

export type TransferVerb = 'Moved' | 'Copied' | 'Pasted'

/**
 * What one transfer reports: "Moved Oral Care to Home & Chores." When only some landed it says how
 * many and why; when none did, just why. `place` null leaves the destination out.
 */
export function describeTransfer(
  verb: TransferVerb,
  names: readonly (string | undefined)[],
  noun: TransferNoun,
  place: string | null,
  done: number = names.length,
  problem: string | null = null,
): string {
  if (done === 0) return problem ?? 'Nothing was changed.'
  const what = done === names.length ? describeItems(names, noun) : `${done} of ${countOf(names.length, noun)}`
  const base = `${verb} ${what}${place ? ` ${verb === 'Pasted' ? 'into' : 'to'} ${place}` : ''}.`
  return problem ? `${base} ${problem}` : base
}

/** After Copy: what is copied and how to paste it, with or without a keyboard. */
export function describeCopied(names: readonly (string | undefined)[], noun: TransferNoun): string {
  return `Copied ${describeItems(names, noun)}. Right-click or hold where you want it, then choose Paste.`
}
