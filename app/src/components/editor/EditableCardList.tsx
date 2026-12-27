import { useRef, useState, type ReactNode } from 'react'
import { ActivityCardGrid } from '@/components/editor/ActivityCardGrid'
import { HiddenInSettingsLink } from '@/components/settings/HiddenItemsPanel'
import { ActionMenu } from '@/components/ui/ActionMenu'
import { SpaceMenu, TransferMenu } from '@/components/ui/TransferMenu'
import { useCopyPasteKeys } from '@/components/ui/useCopyPasteKeys'
import { pasteTargetClass } from '@/components/ui/usePasteTarget'
import { spaceClass, useSpaceMenu } from '@/components/ui/useSpaceMenu'
import type { Point, RowDrop, TransferMode } from '@/domain/dropTargets'
import type { ActivityPlace, ActivityRow } from '@/domain/pickerHierarchy'
import { countOf } from '@/domain/transferWords'
import { cn } from '@/lib/utils'
import type { TransferItem, UseActivityTransferResult } from '@/state/useActivityTransfer'

/** The main row behind the window, for something dragged out of it. */
export interface WindowRowDrop {
  over: (point: Point) => RowDrop | null
  release: (items: TransferItem[], drop: RowDrop | null, copy: boolean) => void
}

/**
 * The editable list in a window: a tile's activities, or an activity's subtypes. Both select, drag,
 * copy, paste and move the same way. While it is on screen, it is where a paste goes.
 */
export function EditableCardList({
  title,
  place,
  placeName,
  visible,
  hidden,
  emptyText,
  colorFor,
  itemsFor,
  onOpen,
  onHide,
  transfer,
  onPaste,
  onSendTo,
  rowDrop,
  canCopyHere = true,
  children,
}: {
  title: 'Activities' | 'Subtypes'
  place: ActivityPlace
  placeName: string
  visible: ActivityRow[]
  hidden: readonly ActivityRow[]
  emptyText: string
  colorFor: (row: ActivityRow) => string | null
  /** What travels when these cards are copied or moved. */
  itemsFor: (ids: readonly string[]) => TransferItem[]
  onOpen: (id: string) => void
  onHide: (id: string) => void
  transfer: UseActivityTransferResult
  onPaste: () => void
  /** Asks where to. */
  onSendTo: (mode: TransferMode, items: TransferItem[]) => void
  rowDrop: WindowRowDrop
  canCopyHere?: boolean
  /** The "add" control. */
  children?: ReactNode
}) {
  const listRef = useRef<HTMLElement>(null)
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const space = useSpaceMenu(transfer.enabled)
  const noun = title === 'Activities' ? 'activity' : 'subtype'
  const hasCopied = transfer.enabled && transfer.pasting !== null
  const paste = hasCopied && !transfer.busy ? onPaste : undefined

  useCopyPasteKeys({
    enabled: transfer.enabled,
    scope: listRef,
    onCopy: () => {
      if (selectedIds.length === 0) return false
      transfer.copy(itemsFor(selectedIds))
      return true
    },
    onPaste: () => {
      paste?.()
      return paste !== undefined
    },
  })

  return (
    <section
      ref={listRef}
      aria-label={title}
      aria-busy={transfer.busy}
      {...space.spaceProps('tileId' in place ? place.tileId : place.parentId)}
      data-paste-target={hasCopied ? '' : undefined}
      className={cn('flex min-h-[160px] flex-col gap-sm', spaceClass, hasCopied && pasteTargetClass)}
    >
      <h4 className="flex min-h-[44px] items-center text-caption font-bold uppercase tracking-tag text-ink-dim">{title}</h4>
      {space.menu && (
        <ActionMenu open at={space.menu.at} onOpenChange={(open) => !open && space.closeMenu()} label={`${placeName} actions`}>
          <SpaceMenu pasting={transfer.pasting} onPaste={paste} onDone={space.closeMenu} />
        </ActionMenu>
      )}
      <ActivityCardGrid
        rows={visible}
        emptyText={emptyText}
        colorFor={colorFor}
        onOpen={onOpen}
        onReorder={(ids, moved) =>
          void transfer.reorderList(
            ids,
            visible.filter((row) => moved.includes(row.id)).map((row) => row.name),
          )
        }
        onHide={onHide}
        onSelectionChange={setSelectedIds}
        rowDrop={transfer.enabled ? { over: rowDrop.over, release: (ids, drop, copy) => rowDrop.release(itemsFor(ids), drop, copy) } : undefined}
        onCopyHere={transfer.enabled && canCopyHere ? (ids) => void transfer.send(itemsFor(ids), place, 'copy') : undefined}
        menuFor={
          transfer.enabled
            ? (ids, close) => (
                <TransferMenu
                  selection={ids.length > 1 ? countOf(ids.length, noun) : null}
                  pasting={transfer.pasting}
                  onCopy={() => transfer.copy(itemsFor(ids))}
                  onPaste={paste}
                  onMoveTo={() => onSendTo('move', itemsFor(ids))}
                  onCopyTo={() => onSendTo('copy', itemsFor(ids))}
                  onDone={close}
                />
              )
            : undefined
        }
      />
      {children}
      <HiddenInSettingsLink count={hidden.length} noun={noun} />
    </section>
  )
}
