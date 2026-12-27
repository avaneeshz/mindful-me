import { useId, useRef, type ReactNode } from 'react'
import { useCategoryTransfer } from '@/components/useCategoryTransfer'
import { AddCategoryControl, AddHeaderButtonChip, CategoryHeading, EditModeControls } from '@/components/HeaderButtonEditor'
import { layoutFromRows, type HeaderButtonConfig, type HeaderButtonGroup, type HeaderButtonLayout } from '@/domain/headerButtons'
import { REORDER_ITEM_ATTR } from '@/components/ui/useSelectableReorder'
import { useListReorder } from '@/components/ui/useListReorder'
import type { UseStructureTransferResult } from '@/state/useStructureTransfer'
import { cn } from '@/lib/utils'

const BUTTON_ATTR = 'data-header-button-id'

/**
 * The categories and their buttons. Outside Edit mode it just renders them.
 * In Edit mode each button is locked (a tap shows "Finish editing to log"
 * instead of logging) and can be dragged — mouse on PC, finger on iPad — to a
 * new spot, in its own category or any other. The same moves are available by
 * tapping: a button's Edit form has a Category picker. A whole category is
 * moved by dragging the grip on its heading (or the arrow keys on that grip).
 *
 * Copying, pasting and moving work the way they do for State Tiles (`useCategoryTransfer`).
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
}: {
  rows: { group: HeaderButtonGroup; buttons: HeaderButtonConfig[] }[]
  groups: HeaderButtonGroup[]
  editMode: boolean
  /** Resolves with whether the new arrangement was kept. */
  onArrange: (layout: HeaderButtonLayout) => Promise<boolean>
  onEdit: (button: HeaderButtonConfig) => void
  onDelete: (button: HeaderButtonConfig) => void
  onAddButton: (group: HeaderButtonGroup) => void
  onAddGroup: (name: string) => void
  onRenameGroup: (id: string, name: string) => void
  onDeleteGroup: (id: string) => void
  /** Every category's id, in the new order, after a category was dragged. */
  onReorderGroups: (orderedIds: string[]) => void
  renderButton: (button: HeaderButtonConfig) => ReactNode
  transfer: UseStructureTransferResult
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
  const board = useCategoryTransfer({
    noun: 'button',
    rootRef: boardRef,
    itemAttr: BUTTON_ATTR,
    editMode,
    layout: layoutFromRows(rows),
    categories: groups.map((g) => ({ id: g.id, label: g.name })),
    nameOf: (id) => byId.get(id)?.label ?? 'that button',
    onArrange,
    transfer,
  })
  const { draggingIds, itemProps, isSelected, wobbles } = board

  return (
    <div ref={boardRef} className="flex flex-col">
      {categories.order.flatMap((groupId) => rowById.get(groupId) ?? []).map((row, index) => {
        const ids = row.buttons.map((b) => b.id)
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
            {...board.sectionProps(row.group.id)}
            className={cn(
              'flex flex-col gap-sm border-t border-line-soft py-sm first:border-t-0 first:pt-0 last:pb-0',
              categories.draggingId === row.group.id && 'rounded-md border-t-0 bg-surface shadow-elevation-2',
              board.sectionClass(row.group.id),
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
              role="group"
              aria-labelledby={headingId}
              className={cn('flex flex-wrap items-center gap-sm', editMode && 'min-h-[40px]')}
            >
              {ids.map((id, position) => {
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
                const dragging = draggingIds.includes(id)
                return (
                  <span
                    key={id}
                    ref={props.ref}
                    onPointerDown={props.onPointerDown}
                    onClickCapture={props.onClickCapture}
                    onContextMenu={board.onContextMenu(id)}
                    style={props.style}
                    data-dragging={props['data-dragging']}
                    {...{ [BUTTON_ATTR]: id, [REORDER_ITEM_ATTR]: '' }}
                    data-selected={selected ? '' : undefined}
                    aria-roledescription="draggable button"
                    aria-current={selected ? 'true' : undefined}
                    className={cn(
                      'relative select-none rounded-full transition-opacity duration-200',
                      selected && 'shadow-elevation-2',
                      dragging && 'opacity-40',
                    )}
                  >
                    {board.marker(row.group.id, position, ids.length)}
                    {/* The wobble sits on this inner span, not the draggable one, so it
                        never fights the drag's own transform. Only selected buttons wobble,
                        and they hold still while being dragged. */}
                    <span
                      inert
                      className={cn(
                        'pointer-events-none block rounded-full transition-transform duration-200',
                        wobbles(id) && 'animate-jiggle',
                        // A selected button is the theme's solid "invert" pair (the same fill as the Done pill).
                        selected && '[&_*]:!text-inv-ink [&_button]:!border-inv-bg [&_button]:!bg-inv-bg',
                      )}
                      style={{ animationDelay: `${-(index % 4) * 0.07 - (position % 3) * 0.05}s` }}
                    >
                      {renderButton(button)}
                    </span>
                    <span data-reorder-ignore="">
                      <EditModeControls button={button} onEdit={() => onEdit(button)} onDelete={() => onDelete(button)} />
                    </span>
                    {board.itemMenu(id, row.group.id)}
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
      {board.overlays}
    </div>
  )
}
