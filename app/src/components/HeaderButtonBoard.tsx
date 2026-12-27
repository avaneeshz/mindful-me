import { useId, useRef, useState, type ReactNode } from 'react'
import { ActionMenu, openMenuFromEvent } from '@/components/ui/ActionMenu'
import { DragStack } from '@/components/ui/DragStack'
import { MoveOrCopy, PromptWindow } from '@/components/ui/MoveOrCopy'
import { pointedItem, useCopyPasteKeys } from '@/components/ui/useCopyPasteKeys'
import { pasteTargetClass, usePasteCategory } from '@/components/ui/usePasteCategory'
import { StructureMenuItems } from '@/components/StructureMenuItems'
import { AddCategoryControl, AddHeaderButtonChip, CategoryHeading, EditModeControls } from '@/components/HeaderButtonEditor'
import { categoryChangedTo, layoutFromRows, type HeaderButtonConfig, type HeaderButtonGroup, type HeaderButtonLayout } from '@/domain/headerButtons'
import { REORDER_ITEM_ATTR, useSelectableReorder } from '@/components/ui/useSelectableReorder'
import { useListReorder } from '@/components/ui/useListReorder'
import { StructureTransferBar } from '@/components/StructureTransferBar'
import type { UseStructureTransferResult } from '@/state/useStructureTransfer'
import { cn } from '@/lib/utils'

/**
 * The categories and their buttons. Outside Edit mode it just renders them.
 * In Edit mode each button is locked (a tap shows "Finish editing to log"
 * instead of logging) and can be dragged — mouse on PC, finger on iPad — to a
 * new spot, in its own category or any other. The same moves are available by
 * tapping: a button's Edit form has a Category picker. A whole category is
 * moved by dragging the grip on its heading (or the arrow keys on that grip).
 *
 * Dropping in another category asks whether to move or copy. A paste goes into the category last
 * clicked, which is highlighted while something is copied.
 */
export function HeaderButtonBoard({
  rows,
  groups,
  editMode,
  onArrange,
  onEdit,
  onDelete,
  onAddButton,
  onAddGroup,
  onRenameGroup,
  onDeleteGroup,
  onReorderGroups,
  renderButton,
  transfer,
  tileCard = null,
}: {
  rows: { group: HeaderButtonGroup; buttons: HeaderButtonConfig[] }[]
  groups: HeaderButtonGroup[]
  editMode: boolean
  onArrange: (layout: HeaderButtonLayout) => void
  onEdit: (button: HeaderButtonConfig) => void
  onDelete: (button: HeaderButtonConfig) => void
  onAddButton: (group: HeaderButtonGroup) => void
  onAddGroup: (name: string) => void
  onRenameGroup: (id: string, name: string) => void
  onDeleteGroup: (id: string) => void
  /** Every category's id, in the new order, after a category was dragged. */
  onReorderGroups: (orderedIds: string[]) => void
  renderButton: (button: HeaderButtonConfig) => ReactNode
  /** Copy / paste of the selected buttons (Edit mode). Omitted: no copy and paste. */
  transfer?: UseStructureTransferResult
  /** The State Tile these buttons belong to; null for the header's own. */
  tileCard?: number | null
}) {
  const idBase = useId()
  const categories = useListReorder({ ids: rows.map((row) => row.group.id), enabled: editMode, onReorder: onReorderGroups })
  const rowById = new Map(rows.map((row) => [row.group.id, row]))
  const byId = new Map(rows.flatMap((row) => row.buttons).map((b) => [b.id, b]))
  // Tapping a button selects it; tapping more buttons in the SAME category adds
  // them (tap a selected one again to drop it from the selection). Dragging any
  // selected button carries the whole selection, to any category. The selection
  // stays through the drag and after the drop, so it can be found again among
  // dozens, and clears when you press anywhere outside the buttons, press
  // Escape, or leave Edit mode. (All of that lives in `useSelectableReorder`.)
  const boardRef = useRef<HTMLDivElement>(null)
  const [menuId, setMenuId] = useState<string | null>(null)
  const [pendingDrop, setPendingDrop] = useState<{ layout: HeaderButtonLayout; ids: string[]; groupId: string } | null>(null)
  const arrangeAndShow = (layout: HeaderButtonLayout, ids: readonly string[]) => {
    onArrange(layout)
    // The drop may have moved it out of view; bring it back into view.
    const id = ids[0]
    if (id) {
      requestAnimationFrame(() => {
        document.querySelector(`[data-header-button-id="${id}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
      })
    }
  }
  const { lanes, selectedIds, draggingId, draggingIds, ghost, itemProps, laneRef, isSelected, wobbles } = useSelectableReorder({
    lanes: layoutFromRows(rows),
    enabled: editMode,
    onCommit: (layout, ids) => {
      const groupId = transfer?.enabled ? categoryChangedTo(layoutFromRows(rows), layout, ids) : null
      if (groupId) setPendingDrop({ layout, ids, groupId })
      else arrangeAndShow(layout, ids)
    },
    onHold: transfer?.enabled ? setMenuId : undefined,
  })

  const canTransfer = editMode && !!transfer?.enabled
  const { pasteTargetId, setPasteTarget, categoryProps } = usePasteCategory(rows.map((row) => row.group.id))
  const hasCopied = canTransfer && transfer?.clipboard?.kind === 'header-buttons'
  /** The whole selection when `id` is part of it, otherwise just that button. */
  const withSelection = (id: string) => (selectedIds.includes(id) ? selectedIds : [id])

  // Ctrl/Cmd + C copies the selected buttons (or the one pointed at), Ctrl/Cmd + V pastes into the category
  // last clicked — forms only. The bar and the menu do the same by tapping, and offer the log data.
  useCopyPasteKeys({
    enabled: canTransfer,
    scope: boardRef,
    onCopy: () => {
      const pointed = boardRef.current && pointedItem(boardRef.current, 'data-header-button-id')
      const ids = selectedIds.length > 0 ? selectedIds : pointed ? [pointed] : []
      if (ids.length === 0) return false
      transfer?.copyButtons(ids)
      return true
    },
    onPaste: () => {
      if (!hasCopied || transfer?.busy) return false
      void transfer?.pasteButtons(pasteTargetId, tileCard, false)
      return true
    },
  })

  return (
    <div ref={boardRef} className="flex flex-col">
      {editMode && transfer?.enabled && (
        <div className="pb-sm">
          <StructureTransferBar
            kind="header-buttons"
            selectedCount={selectedIds.length}
            clipboard={transfer.clipboard}
            targets={groups.map((g) => ({ id: g.id, label: g.name }))}
            targetId={pasteTargetId}
            onTargetChange={setPasteTarget}
            busy={transfer.busy}
            message={transfer.message}
            onCopy={() => transfer.copyButtons(selectedIds)}
            onPaste={(targetId, withLog) => void transfer.pasteButtons(targetId, tileCard, withLog)}
          />
        </div>
      )}
      {categories.order.flatMap((groupId) => rowById.get(groupId) ?? []).map((row, index) => {
        const ids = lanes.find((lane) => lane.groupId === row.group.id)?.buttonIds ?? []
        if (ids.length === 0 && !editMode) return null
        const headingId = `${idBase}-${row.group.id}`
        const moving = categories.rowProps(row.group.id)
        return (
          <section
            key={row.group.id}
            ref={moving.ref}
            style={moving.style}
            data-dragging={moving['data-dragging']}
            aria-labelledby={headingId}
            {...(canTransfer ? categoryProps(row.group.id) : null)}
            data-paste-target={hasCopied && pasteTargetId === row.group.id ? '' : undefined}
            className={cn(
              'flex flex-col gap-sm border-t border-line-soft py-sm first:border-t-0 first:pt-0 last:pb-0',
              categories.draggingId === row.group.id && 'rounded-md border-t-0 bg-surface shadow-elevation-2',
              hasCopied && pasteTargetId === row.group.id && pasteTargetClass,
            )}
          >
            <CategoryHeading
              group={row.group}
              groups={groups}
              buttonCount={row.buttons.length}
              count={rows.length}
              editMode={editMode}
              headingId={headingId}
              handle={categories.handleProps(row.group.id)}
              onRename={(name) => onRenameGroup(row.group.id, name)}
              onDelete={() => onDeleteGroup(row.group.id)}
            />
            <div
              ref={laneRef(row.group.id)}
              role="group"
              aria-labelledby={headingId}
              className={cn('flex flex-wrap items-center gap-sm', editMode && 'min-h-[40px]')}
            >
              {ids.map((id) => {
                const button = byId.get(id)
                if (!button) return null
                if (!editMode) {
                  return (
                    <span key={id} className="relative">
                      {renderButton(button)}
                    </span>
                  )
                }
                const props = itemProps(id)
                const selected = isSelected(id)
                // While several travel together their own slots are placeholders showing where they'll land.
                const inGroupDrag = draggingIds.length > 1 && draggingIds.includes(id)
                return (
                  <span
                    key={id}
                    ref={props.ref}
                    onPointerDown={props.onPointerDown}
                    onClickCapture={props.onClickCapture}
                    onContextMenu={transfer?.enabled ? (event) => openMenuFromEvent(event, () => setMenuId(id)) : undefined}
                    style={props.style}
                    data-dragging={props['data-dragging']}
                    data-header-button-id={id}
                    {...{ [REORDER_ITEM_ATTR]: '' }}
                    data-selected={selected ? '' : undefined}
                    aria-roledescription="draggable button"
                    aria-current={selected ? 'true' : undefined}
                    className={cn(
                      'relative select-none rounded-full transition-opacity duration-200',
                      selected && 'shadow-elevation-2',
                      inGroupDrag && 'opacity-40',
                      draggingId === id && 'shadow-elevation-2',
                    )}
                  >
                    {/* The wobble sits on this inner span, not the draggable one, so it
                        never fights the drag's own transform. Only selected buttons wobble,
                        and they hold still while being dragged. */}
                    <span
                      inert
                      className={cn(
                        'pointer-events-none block rounded-full transition-transform duration-200',
                        inGroupDrag && 'scale-95',
                        wobbles(id) && 'animate-jiggle',
                        // A selected button is the theme's solid "invert" pair (the same fill as the Done pill).
                        selected && '[&_*]:!text-inv-ink [&_button]:!border-inv-bg [&_button]:!bg-inv-bg',
                      )}
                      style={{ animationDelay: `${-(index % 4) * 0.07 - (ids.indexOf(id) % 3) * 0.05}s` }}
                    >
                      {renderButton(button)}
                    </span>
                    <span data-reorder-ignore="">
                      <EditModeControls button={button} onEdit={() => onEdit(button)} onDelete={() => onDelete(button)} />
                    </span>
                    {transfer?.enabled && (
                      <ActionMenu open={menuId === id} onOpenChange={(open) => setMenuId(open ? id : null)} label={`${button.label} actions`}>
                        <StructureMenuItems
                          kind="header-buttons"
                          count={withSelection(id).length}
                          clipboard={transfer.clipboard}
                          onCopy={() => {
                            setMenuId(null)
                            transfer.copyButtons(withSelection(id))
                          }}
                          onPaste={(withLog) => {
                            setMenuId(null)
                            void transfer.pasteButtons(row.group.id, tileCard, withLog)
                          }}
                        />
                      </ActionMenu>
                    )}
                  </span>
                )
              })}
              {editMode && (
                <span data-reorder-ignore="">
                  <AddHeaderButtonChip onClick={() => onAddButton(row.group)} />
                </span>
              )}
            </div>
          </section>
        )
      })}
      {editMode && (
        <div className="pt-sm" data-reorder-ignore="">
          <AddCategoryControl groups={groups} onAdd={onAddGroup} />
        </div>
      )}
      <DragStack ghost={ghost} label={ghost ? (byId.get(ghost.primaryId)?.label ?? '') : ''} />
      <PromptWindow open={pendingDrop !== null} onCancel={() => setPendingDrop(null)}>
        {pendingDrop && (
          <MoveOrCopy
            title={`${pendingDrop.ids.length === 1 ? `“${byId.get(pendingDrop.ids[0]!)?.label ?? ''}”` : `${pendingDrop.ids.length} buttons`} to ${groups.find((g) => g.id === pendingDrop.groupId)?.name ?? 'that category'}`}
            busy={transfer?.busy ?? false}
            offerLog
            onCancel={() => setPendingDrop(null)}
            onAnswer={(mode, withLog) => {
              setPendingDrop(null)
              if (mode === 'move') arrangeAndShow(pendingDrop.layout, pendingDrop.ids)
              else void transfer?.copyButtonsTo(pendingDrop.ids, pendingDrop.groupId, tileCard, withLog)
            }}
          />
        )}
      </PromptWindow>
    </div>
  )
}
