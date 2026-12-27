import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Pencil, Trash2 } from 'lucide-react'
import { boxesOf } from '@/components/ui/boxes'
import { InsertMarker } from '@/components/ui/InsertMarker'
import { pasteTargetClass } from '@/components/ui/usePasteTarget'
import { ActionMenu, openMenuFromEvent } from '@/components/ui/ActionMenu'
import { DragStack } from '@/components/ui/DragStack'
import { insertIndexAt, isOverBoxes, orderAfterInsert, type Point, type RowDrop } from '@/domain/dropTargets'
import { colorTintStyle } from '@/components/ui/colorStyles'
import { REORDER_ITEM_ATTR, useSelectableReorder } from '@/components/ui/useSelectableReorder'
import { moveInOrder, type ActivityRow } from '@/domain/pickerHierarchy'
import { resolveIcon } from '@/lib/iconRegistry'
import { cn } from '@/lib/utils'

const LANE = 'activities'
/** Marks a card; its value is the activity's id. */
export const CARD_ATTR = 'data-activity-id'
/** How far outside the cards a drag still reorders them. */
const LIST_MARGIN = 24

type CardDrop = { place: 'list'; index: number } | { place: 'row'; drop: RowDrop }

const badge =
  'absolute top-xs z-10 flex size-[24px] items-center justify-center rounded-full border border-line bg-surface text-ink-dim transition-colors hover:bg-inv-bg hover:text-inv-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink'

/**
 * A tile's activities, or an activity's subtypes, as square cards, laid out like the tile row. Tap a card
 * to select it, then drag to reorder (the same select-and-drag the tiles and
 * header buttons use). From the keyboard, select a card, then the arrow keys
 * move it. A card dragged out of the grid can be dropped on the main row (`rowDrop`); with Ctrl
 * (Option on a Mac) held it is copied instead (`onCopyHere` when that is into this same list).
 * Holding a card, or right-clicking it, opens its menu (`menuFor`). The pencil opens that activity's editor; the bin hides it.
 */
export function ActivityCardGrid({
  rows,
  emptyText,
  colorFor,
  onOpen,
  onReorder,
  onHide,
  onSelectionChange,
  rowDrop,
  onCopyHere,
  menuFor,
}: {
  rows: ActivityRow[]
  emptyText: string
  colorFor?: (row: ActivityRow) => string | null
  onOpen: (id: string) => void
  /** The new order, and which cards were moved. */
  onReorder: (orderedIds: string[], movedIds: string[]) => void
  onHide: (id: string) => void
  onSelectionChange?: (ids: string[]) => void
  /** The main row behind the window: what a point there means, and letting go of the cards. */
  rowDrop?: { over: (point: Point) => RowDrop | null; release: (ids: string[], drop: RowDrop | null, copy: boolean) => void }
  onCopyHere?: (ids: string[]) => void
  /** The menu for these cards. */
  menuFor?: (ids: string[], close: () => void) => ReactNode
}) {
  const byId = new Map(rows.map((r) => [r.id, r]))
  const gridRef = useRef<HTMLDivElement>(null)
  /** Left the grid during this drag: from then on it is about the main row. */
  const left = useRef(false)
  /** The gap in this list a drag points at, or that it would add a copy to the list. */
  const [listDrop, setListDrop] = useState<number | 'copy' | null>(null)
  const [menuId, setMenuId] = useState<string | null>(null)
  const { draggingIds, ghost, itemProps, isSelected, wobbles, toggleSelected, selectedIds } = useSelectableReorder<CardDrop>({
    lanes: [{ groupId: LANE, buttonIds: rows.map((r) => r.id) }],
    enabled: true,
    onCommit: () => {},
    canCopy: !!rowDrop,
    onHold: menuFor ? setMenuId : undefined,
    resolveDrop: (_ids, point, copy) => {
      const boxes = boxesOf(gridRef.current, CARD_ATTR)
      if (!rowDrop || (!left.current && isOverBoxes(point, boxes, LIST_MARGIN))) {
        const index = insertIndexAt(point, boxes)
        setListDrop(!copy ? index : onCopyHere ? 'copy' : null)
        return { place: 'list', index }
      }
      left.current = true
      setListDrop(null)
      const drop = rowDrop.over(point)
      return drop && { place: 'row', drop }
    },
    onDropAt: (ids, dropped, copy) => {
      const wasOut = left.current
      left.current = false
      setListDrop(null)
      if (wasOut) rowDrop?.release(ids, dropped?.place === 'row' ? dropped.drop : null, copy)
      else if (dropped?.place === 'list') {
        if (copy) onCopyHere?.(ids)
        else {
          const order = rows.map((r) => r.id)
          const next = orderAfterInsert(order, ids, dropped.index)
          if (next.join() !== order.join()) onReorder(next, ids)
        }
      }
    },
  })

  useLayoutEffect(() => {
    onSelectionChange?.(selectedIds)
    // Before the next key press can arrive: Ctrl+C right after a click must see it.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- report the selection, not a new callback
  }, [selectedIds])

  if (rows.length === 0) return <p className="text-caption text-ink-dim">{emptyText}</p>

  const ordered = rows
  const orderedIds = ordered.map((r) => r.id)
  const move = (id: string, delta: -1 | 1) => {
    const next = moveInOrder(orderedIds, id, delta)
    if (next) onReorder(next, [id])
  }

  return (
    <div className="flex flex-col gap-sm">
      <DragStack ghost={ghost} label={ghost ? (byId.get(ghost.primaryId)?.name ?? '') : ''} />
      <div
        ref={gridRef}
        className={cn('grid grid-cols-[repeat(auto-fill,minmax(88px,1fr))] gap-sm', listDrop === 'copy' && pasteTargetClass)}
      >
        {ordered.map((row, index) => {
          const Icon = resolveIcon(row.iconKey)
          const drag = itemProps(row.id)
          const selected = isSelected(row.id)
          const dragging = draggingIds.includes(row.id)
          return (
            <div
              key={row.id}
              ref={drag.ref}
              onPointerDown={drag.onPointerDown}
              style={drag.style}
              data-dragging={drag['data-dragging']}
              onClickCapture={drag.onClickCapture}
              onContextMenu={menuFor && ((event) => openMenuFromEvent(event, () => setMenuId(row.id)))}
              {...{ [REORDER_ITEM_ATTR]: '', [CARD_ATTR]: row.id }}
              aria-roledescription="draggable activity"
              className={cn('relative min-w-0 select-none rounded-lg', selected && 'shadow-elevation-2', dragging && 'opacity-40')}
            >
              <InsertMarker at={typeof listDrop === 'number' ? listDrop : null} index={index} count={ordered.length} />
              {menuFor && (
                <ActionMenu open={menuId === row.id} onOpenChange={(open) => setMenuId(open ? row.id : null)} label={`${row.name} actions`}>
                  {menuFor(selected ? selectedIds : [row.id], () => setMenuId(null))}
                </ActionMenu>
              )}
              <div
                className={cn('rounded-lg', wobbles(row.id) && 'animate-jiggle')}
                style={{ animationDelay: `${-(index % 4) * 0.07 - (index % 3) * 0.05}s` }}
              >
                <button
                  type="button"
                  aria-label={`${row.name} — select to move`}
                  aria-pressed={selected}
                  // A press is handled by the wrapper (tap selects, drag moves); a click with no pointer is the keyboard.
                  onClick={(event) => {
                    if (event.detail === 0) toggleSelected(row.id)
                  }}
                  onKeyDown={(event) => {
                    if (selectedIds.length !== 1 || !selected) return
                    const delta = event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : 0
                    if (delta === 0) return
                    event.preventDefault()
                    move(row.id, delta)
                  }}
                  className={cn(
                    'relative flex aspect-square w-full cursor-pointer flex-col items-center justify-center gap-sm overflow-hidden',
                    'rounded-lg border bg-bg p-sm transition-colors hover:border-ink',
                    'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink',
                    selected ? 'border-ink shadow-[0_0_0_1px_var(--ink)]' : 'border-line',
                  )}
                  style={colorTintStyle(colorFor?.(row) ?? null, { border: !selected })}
                >
                  <Icon aria-hidden="true" className="size-[20px] shrink-0 text-ink" />
                  <span aria-hidden="true" className="line-clamp-2 w-full px-xs text-center text-micro font-bold leading-tight text-ink">
                    {row.name}
                  </span>
                </button>
              </div>
              <span data-reorder-ignore="">
                <button type="button" aria-label={`Edit ${row.name}`} onClick={() => onOpen(row.id)} className={cn(badge, 'left-xs')}>
                  <Pencil aria-hidden="true" className="size-[12px]" />
                </button>
                <button type="button" aria-label={`Hide ${row.name}`} onClick={() => onHide(row.id)} className={cn(badge, 'right-xs')}>
                  <Trash2 aria-hidden="true" className="size-[12px]" />
                </button>
              </span>
            </div>
          )
        })}
      </div>
    </div>
  )
}
