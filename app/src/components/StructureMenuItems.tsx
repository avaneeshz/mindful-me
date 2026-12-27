import { ClipboardPaste, Copy } from 'lucide-react'
import { MenuItem } from '@/components/ui/MenuItem'
import { describeStructureCount, type StructureClipboard } from '@/domain/structureClipboard'

/** The menu of a header button or a state tile in Edit mode: copy it, or paste into its category. */
export function StructureMenuItems({
  kind,
  count,
  clipboard,
  onCopy,
  onPaste,
}: {
  kind: StructureClipboard['kind']
  /** How many items Copy takes. */
  count: number
  clipboard: StructureClipboard | null
  onCopy: () => void
  onPaste: (withLog: boolean) => void
}) {
  const icon = 'size-[14px]'
  return (
    <>
      <MenuItem icon={<Copy aria-hidden="true" className={icon} />} onSelect={onCopy}>
        {count > 1 ? `Copy ${describeStructureCount(kind, count)}` : 'Copy'}
      </MenuItem>
      {clipboard?.kind === kind && (
        <>
          <MenuItem icon={<ClipboardPaste aria-hidden="true" className={icon} />} onSelect={() => onPaste(false)}>
            Paste here (forms only)
          </MenuItem>
          <MenuItem icon={<ClipboardPaste aria-hidden="true" className={icon} />} onSelect={() => onPaste(true)}>
            Paste here with log data
          </MenuItem>
        </>
      )}
    </>
  )
}
