import { useId } from 'react'
import { ClipboardPaste, Copy } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { fieldClass, labelClass } from '@/components/ui/formField'
import { REORDER_ITEM_ATTR } from '@/components/ui/useSelectableReorder'
import { describeStructureCount, type StructureClipboard } from '@/domain/structureClipboard'

/**
 * Copy / paste for the items selected in Edit mode (header buttons or state tiles). Always there in
 * Edit mode, at the same height: if it came and went, everything below would shift under a drag.
 * Pasting asks where (a category) and whether the log data comes along; by default a copy has the
 * forms and fields only. Everything here is a tap — the keyboard shortcuts (Ctrl/Cmd + C and V)
 * are an extra.
 */
export function StructureTransferBar({
  kind,
  selectedCount,
  clipboard,
  targets,
  targetId,
  onTargetChange,
  busy,
  message,
  onCopy,
  onPaste,
}: {
  kind: StructureClipboard['kind']
  selectedCount: number
  clipboard: StructureClipboard | null
  /** The categories a paste can go into. */
  targets: readonly { id: string; label: string }[]
  /** The category a paste goes into: the one last clicked, or picked here. */
  targetId: string | null
  onTargetChange: (id: string) => void
  busy: boolean
  message: string | null
  onCopy: () => void
  onPaste: (targetId: string | null, withLog: boolean) => void
}) {
  const selectId = useId()
  const pending = clipboard && clipboard.kind === kind ? (clipboard.kind === 'header-buttons' ? clipboard.ids.length : clipboard.cards.length) : 0

  return (
    // Pressing in the bar must not clear the selection it acts on (the board clears it on any press outside its items).
    <section
      aria-label="Copy and paste"
      className="flex min-h-[70px] flex-wrap items-center gap-sm rounded-md border border-line p-md"
      data-reorder-ignore=""
      {...{ [REORDER_ITEM_ATTR]: '' }}
    >
        <Button type="button" variant="outline" onClick={onCopy} disabled={busy || selectedCount === 0}>
          <Copy aria-hidden="true" className="size-[16px]" />
          {selectedCount > 0 ? `Copy ${describeStructureCount(kind, selectedCount)}` : 'Copy'}
        </Button>
        {pending > 0 && (
          <>
            {targets.length > 1 && (
              <div className="flex items-center gap-sm">
                <label htmlFor={selectId} className={labelClass}>
                  Paste into
                </label>
                <select
                  id={selectId}
                  className={`${fieldClass} !w-auto`}
                  value={targetId ?? ''}
                  onChange={(event) => onTargetChange(event.target.value)}
                  disabled={busy}
                >
                  {targets.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.label}
                    </option>
                  ))}
                </select>
              </div>
            )}
            <Button type="button" variant="outline" onClick={() => onPaste(targetId, false)} disabled={busy}>
              <ClipboardPaste aria-hidden="true" className="size-[16px]" />
              Paste {describeStructureCount(kind, pending)} (forms only)
            </Button>
            <Button type="button" variant="outline" onClick={() => onPaste(targetId, true)} disabled={busy}>
              Paste with log data
            </Button>
          </>
        )}
      <p role="status" className="text-caption font-medium text-ink-dim">
        {message ??
          (pending > 0
            ? 'Click a category to paste into it.'
            : `Select ${kind === 'header-buttons' ? 'buttons' : 'tiles'} to copy, or hold one for its menu.`)}
      </p>
    </section>
  )
}
