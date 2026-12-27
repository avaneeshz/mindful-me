import type { ReactNode } from 'react'
import { ClipboardPaste, Copy, CornerDownRight, MoveRight } from 'lucide-react'
import { MenuItem } from '@/components/ui/MenuItem'

const icon = 'size-[14px]'

export interface ExtraAction {
  label: string
  icon: ReactNode
  onSelect: () => void
}

/**
 * The menu of anything that can be copied or moved — a header button, a state tile, a main tile, an
 * activity. Always the same four actions in the same order; one that does not apply right now is
 * greyed out rather than missing. `extra` holds the few that only some items have.
 */
export function TransferMenu({
  selection,
  pasting,
  onCopy,
  onPaste,
  onMoveTo,
  onCopyTo,
  extra = [],
  note,
  onDone,
}: {
  /** What Copy and Move act on when it is more than the one item: "3 buttons". */
  selection?: string | null
  /** What Paste brings: "1 button". */
  pasting?: string | null
  onCopy?: () => void
  onPaste?: () => void
  onMoveTo?: () => void
  onCopyTo?: () => void
  extra?: readonly ExtraAction[]
  /** One line under the actions, for why some are greyed out. */
  note?: string
  /** Closes the menu; runs before the action. */
  onDone: () => void
}) {
  const row = (label: string, glyph: ReactNode, action?: () => void, detail?: string | null) => (
    <MenuItem
      key={label}
      icon={glyph}
      detail={detail}
      disabled={!action}
      onSelect={() => {
        onDone()
        action?.()
      }}
    >
      {label}
    </MenuItem>
  )
  return (
    <>
      {row('Copy', <Copy aria-hidden="true" className={icon} />, onCopy, onCopy && selection)}
      {row('Paste', <ClipboardPaste aria-hidden="true" className={icon} />, onPaste, onPaste && pasting)}
      {row('Move to…', <MoveRight aria-hidden="true" className={icon} />, onMoveTo, onMoveTo && selection)}
      {row('Copy to…', <CornerDownRight aria-hidden="true" className={icon} />, onCopyTo, onCopyTo && selection)}
      {extra.length > 0 && <span aria-hidden="true" className="mx-sm my-xs border-t border-line-soft" />}
      {extra.map((action) => row(action.label, action.icon, action.onSelect))}
      {note && <p className="px-sm pb-xs pt-px text-caption text-ink-dim">{note}</p>}
    </>
  )
}

/** The menu of an empty spot: only Paste makes sense there. */
export function SpaceMenu({
  pasting,
  onPaste,
  extra = [],
  onDone,
}: {
  pasting?: string | null
  onPaste?: () => void
  extra?: readonly ExtraAction[]
  onDone: () => void
}) {
  const act = (action?: () => void) => () => {
    onDone()
    action?.()
  }
  return (
    <>
      <MenuItem icon={<ClipboardPaste aria-hidden="true" className={icon} />} detail={onPaste && pasting} disabled={!onPaste} onSelect={act(onPaste)}>
        Paste here
      </MenuItem>
      {extra.map((action) => (
        <MenuItem key={action.label} icon={action.icon} onSelect={act(action.onSelect)}>
          {action.label}
        </MenuItem>
      ))}
    </>
  )
}

export const pasteIcon = <ClipboardPaste aria-hidden="true" className={icon} />
