import { useEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from 'react'
import { EditableTileRow } from '@/components/editor/EditableTileRow'
import { CheckCircle2, Circle, Info, MoreHorizontal, SquareCheck, X } from 'lucide-react'
import * as Dialog from '@radix-ui/react-dialog'
import {
  activityCatalogVersion,
  cardsForCategory,
  effectiveCategories,
  effectiveCategoryOrder,
  subscribeActivityCatalog,
} from '@/data/activities'
import { isCardLocked, tileProgress, isTileLocked, type TileProgress } from '@/domain/disappear'
import { insertIndexAt, isOverBoxes, orderAfterInsert, type RowDrop } from '@/domain/dropTargets'
import type { ActivityCard, ActivityList, Category, CategoryId } from '@/domain/types'
import { ActionMenu, openMenuFromEvent } from '@/components/ui/ActionMenu'
import { colorTintStyle } from '@/components/ui/colorStyles'
import { DragStack } from '@/components/ui/DragStack'
import { pointedItem, useCopyPasteKeys } from '@/components/ui/useCopyPasteKeys'
import { usePointerReorder, type PointerReorder } from '@/components/ui/usePointerReorder'
import { cn } from '@/lib/utils'
import { useActivityColors } from '@/state/useActivityColors'
import { useActivityTransfer } from '@/state/useActivityTransfer'
import { boxesOf, DROP_TILE_ATTR, useMainRow } from '@/components/editor/useMainRow'
import {
  ActivityMenuItems,
  InsertMarker,
  MainTileMenuItems,
  TransferPromptDialog,
  TransferToolbar,
} from '@/components/editor/ActivityTransferUI'

const CHIP_ATTR = 'data-activity-name'
/** How far outside the list of activities a drag still reorders it. */
const LIST_MARGIN = 24

type ChipDrop = { place: 'list' | 'row'; drop: RowDrop }

/** e.g. "1 activity totalling 30 minutes", "2 activities totalling 30 minutes". */
export function describeSlotContents(activityCount: number, usedMinutes: number): string {
  const activities = `${activityCount} ${activityCount === 1 ? 'activity' : 'activities'}`
  const minutes = `${usedMinutes} ${usedMinutes === 1 ? 'minute' : 'minutes'}`
  return `${activities} totalling ${minutes}`
}

/** e.g. "3 of 5 done" */
function describeProgress(progress: TileProgress): string {
  return `${progress.done} of ${progress.total} done`
}

interface TileRowProps {
  /** True when the slot can take nothing further and nothing is staged. */
  atCapacity: boolean
  activityCount: number
  usedMinutes: number
  /** Today's (viewed day's) full activity list — what `auto:N` disappear rules count against. */
  activities: ActivityList
  /** Item names the user has manually marked done today (Tile Redesign §5). */
  dismissed: ReadonlySet<string>
  onPickCard: (cardName: string) => void
  onToggleDismiss: (cardName: string) => void
  /** Edit mode: the row becomes the inline tile editor (`EditableTileRow`) instead of the logging row. */
  editMode?: boolean
}

/**
 * Tile row (Modal Redesign §1, then Section B of the theme/panel round,
 * then the popup round) — the 9 tiles as one fill-width horizontal row
 * (never a 3x3 grid, never scrolling). Tapping a tile opens that category's
 * items in a popup dialog (the same Radix Dialog pattern `LogActivityModal`
 * uses — deliberately no `<Dialog.Portal>`, see the comment above its
 * `Dialog.Root` for why), reusing `ItemChip`'s grid content and
 * `PanelHeader`'s icon/label/progress as the dialog's own header. Picking a
 * card inside it calls `onPickCard` and closes the dialog, so
 * `LogActivityModal` opens on top exactly as it does today — that modal is
 * driven entirely by `staging.cardName`, unrelated to this dialog's own open
 * state. Tapping the same tile again, or the dialog's own close affordance
 * (X button, Escape, overlay click), closes it; tapping a different tile
 * swaps the dialog's contents in place.
 */
export function TileRow(props: TileRowProps) {
  // Two separate components (not one with a branch) so the editing row's
  // `usePickerData` hook only ever runs while Edit mode is actually on.
  return props.editMode ? <EditableTileRow /> : <LoggingTileRow {...props} />
}

function LoggingTileRow({
  atCapacity,
  activityCount,
  usedMinutes,
  activities,
  dismissed,
  onPickCard,
  onToggleDismiss,
}: TileRowProps) {
  const [openCategory, setOpenCategory] = useState<CategoryId | null>(null)
  const colors = useActivityColors()
  const transfer = useActivityTransfer()
  const mainRow = useMainRow(transfer)
  const [selecting, setSelecting] = useState(false)
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set())
  const [menuFor, setMenuFor] = useState<string | null>(null)
  const [tileMenuFor, setTileMenuFor] = useState<string | null>(null)
  /** The gap in the open list a dragged activity would land in. */
  const [listDrop, setListDrop] = useState<RowDrop | null>(null)
  /** The drag has left the list: the popup steps aside so the main row can be reached. */
  const [away, setAway] = useState(false)
  const popupRef = useRef<HTMLDivElement>(null)
  const sectionRef = useRef<HTMLDivElement>(null)
  // The catalog is a registry outside React: re-render when a move or a new order changes it.
  useSyncExternalStore(subscribeActivityCatalog, activityCatalogVersion, activityCatalogVersion)

  // Each tile's list starts clean: nothing selected, no menu.
  useEffect(() => {
    setSelecting(false)
    setSelected(new Set())
    setMenuFor(null)
    setListDrop(null)
    setAway(false)
  }, [openCategory])

  const categories = effectiveCategories()
  const categoryOrder = effectiveCategoryOrder()
  const openCards = openCategory ? cardsForCategory(openCategory) : null
  const openProgress = openCards ? tileProgress(openCards, activities, dismissed) : null
  const openCategoryDef = openCategory ? categories[openCategory] : null
  const openNames = openCards?.map((card) => card.name) ?? []

  function toggleTile(categoryId: CategoryId) {
    transfer.clearMessage()
    setOpenCategory((current) => (current === categoryId ? null : categoryId))
  }

  function toggleSelected(name: string) {
    setSelected((current) => {
      const next = new Set(current)
      if (next.has(name)) next.delete(name)
      else next.add(name)
      return next
    })
  }

  /** The activities an action on `name` applies to: every ticked one when it is among them, otherwise just it. */
  function targetNames(name: string): string[] {
    return selecting && selected.has(name) ? openNames.filter((n) => selected.has(n)) : [name]
  }
  const itemsFor = (names: readonly string[]) => (openCategory ? transfer.itemsIn(openCategory, names) : [])

  function stopSelecting() {
    setSelected(new Set())
    setSelecting(false)
  }

  /** A form tile opens its one activity's form at once; a locked (done) one does nothing. */
  function pickDirect(categoryId: CategoryId) {
    const card = cardsForCategory(categoryId)[0]
    if (!card) {
      toggleTile(categoryId)
      return
    }
    if (!isCardLocked(card, activities, dismissed)) onPickCard(card.name)
  }

  // Activities in the open list: drag within it to reorder, or out of it to the main row.
  const chips = usePointerReorder<ChipDrop>({
    lanes: [{ groupId: 'chips', buttonIds: openNames }],
    enabled: transfer.enabled && !transfer.busy,
    selectedIds: selecting ? [...selected] : [],
    touchHold: true,
    onCommit: () => {},
    onHold: setMenuFor,
    resolveDrop: (_names, point) => {
      if (!away) {
        const boxes = boxesOf(popupRef.current, CHIP_ATTR)
        if (isOverBoxes(point, boxes, LIST_MARGIN)) {
          const drop: RowDrop = { kind: 'insert', index: insertIndexAt(point, boxes) }
          setListDrop(drop)
          return { place: 'list', drop }
        }
        setListDrop(null)
        setAway(true)
        mainRow.rowRef.current?.scrollIntoView({ block: 'nearest' })
      }
      const drop = mainRow.over(point, openCategory)
      return drop && { place: 'row', drop }
    },
    onDropAt: (names, dropped) => {
      setListDrop(null)
      mainRow.clearDrop()
      setAway(false)
      if (!dropped) return
      if (dropped.place === 'list') {
        if (dropped.drop.kind !== 'insert') return
        const next = orderAfterInsert(openNames, names, dropped.drop.index)
        if (next.join('\u0000') !== openNames.join('\u0000')) transfer.reorderList(itemsFor(next).map((item) => item.id))
        return
      }
      const items = itemsFor(openNames.filter((n) => names.includes(n)))
      setOpenCategory(null)
      mainRow.release(items, dropped.drop)
    },
  })

  // Form tiles on the row itself: onto another tile, or to another place. List tiles only move in Edit mode.
  const tileDrag = usePointerReorder<RowDrop>({
    lanes: [{ groupId: 'tiles', buttonIds: categoryOrder }],
    enabled: transfer.enabled && !transfer.busy,
    touchHold: true,
    onCommit: () => {},
    onHold: setTileMenuFor,
    canDrag: (id) => categories[id]?.direct === true,
    resolveDrop: ([id], point) => mainRow.over(point, id ?? null),
    onDropAt: ([id], drop) => {
      const item = id ? transfer.mainTileItem(id) : null
      mainRow.release(item ? [item] : [], drop)
    },
  })

  // Ctrl/Cmd + C copies the ticked activities, else the one pointed at (or focused); Ctrl/Cmd + V pastes into
  // the open tile, or with none open into the tile pointed at.
  useCopyPasteKeys({
    enabled: transfer.enabled,
    scope: openCategory ? popupRef : sectionRef,
    onCopy: () => {
      if (openCategory) {
        const name = popupRef.current && pointedItem(popupRef.current, CHIP_ATTR)
        const names = selecting && selected.size > 0 ? openNames.filter((n) => selected.has(n)) : name ? [name] : []
        const items = itemsFor(names)
        if (items.length === 0) return false
        transfer.copy(items)
        return true
      }
      const tileId = sectionRef.current && pointedItem(sectionRef.current, DROP_TILE_ATTR)
      if (!tileId) return false
      const item = transfer.mainTileItem(tileId)
      if (item) transfer.copy([item])
      else transfer.say('Open the tile, then copy one of its activities.')
      return true
    },
    onPaste: () => {
      if (!transfer.clipboard || transfer.busy) return false
      const tileId = openCategory ?? (sectionRef.current && pointedItem(sectionRef.current, DROP_TILE_ATTR))
      if (tileId) void transfer.paste(tileId)
      else transfer.say('Open a tile, or point at one, then paste.')
      return true
    },
  })

  const dragged = chips.ghost ?? tileDrag.ghost
  const dragLabel = chips.ghost?.primaryId ?? (tileDrag.ghost ? categories[tileDrag.ghost.primaryId]?.label : undefined) ?? ''

  return (
    <div ref={sectionRef}>
      {/*
        `role="status"` matches the capacity message that used to sit above
        the flat picker grid. The reason has to be ANNOUNCED, not merely
        present on screen — assistive tech can't otherwise tell why the row
        below just went `aria-hidden`.
      */}
      {atCapacity && (
        <p
          role="status"
          className="mb-lg flex items-start gap-sm rounded-md bg-bg px-md py-sm text-note font-medium text-ink"
        >
          <Info aria-hidden="true" className="mt-px size-[14px] shrink-0 text-ink-dim" />
          <span>
            This slot is full — {describeSlotContents(activityCount, usedMinutes)}.{' '}
            <span className="sr-only">The activity list above is unavailable until there is room. </span>
            {activityCount === 1 ? 'Remove it' : 'Remove one'} above to free up space, or choose a
            different slot.
          </span>
        </p>
      )}

      <div ref={mainRow.rowRef} className={cn('tile-row', atCapacity && 'opacity-40')}>
        {categoryOrder.map((categoryId, index) => {
          const category = categories[categoryId]
          const progress = tileProgress(cardsForCategory(categoryId), activities, dismissed)
          const isActive = openCategory === categoryId
          return (
            <Tile
              key={categoryId}
              drag={transfer.enabled ? tileDrag.itemProps(categoryId) : undefined}
              held={tileDrag.heldId === categoryId}
              dragging={tileDrag.draggingIds.includes(categoryId)}
              dropHere={mainRow.drop?.kind === 'into' && mainRow.drop.id === categoryId}
              marker={<InsertMarker drop={mainRow.drop} index={index} count={categoryOrder.length} />}
              onOpenMenu={transfer.enabled ? () => setTileMenuFor(categoryId) : undefined}
              menu={
                transfer.enabled && (
                  <ActionMenu open={tileMenuFor === categoryId} onOpenChange={(open) => setTileMenuFor(open ? categoryId : null)} label={`${category.label} actions`}>
                    <MainTileMenuItems
                      tile={category}
                      index={index}
                      transfer={transfer}
                      onPrompt={mainRow.setPrompt}
                      onDone={() => setTileMenuFor(null)}
                    />
                  </ActionMenu>
                )
              }
              category={category}
              color={colors.tileColor(categoryId)}
              progress={progress}
              isActive={isActive}
              hiddenFromAT={atCapacity}
              onToggle={() => (category.direct ? pickDirect(categoryId) : toggleTile(categoryId))}
            />
          )
        })}
      </div>

      {!openCategory && transfer.message && (
        <p role="status" className="mt-sm text-caption font-medium text-ink">
          {transfer.message}
        </p>
      )}
      <DragStack ghost={dragged} label={dragLabel} />
      <TransferPromptDialog
        prompt={mainRow.prompt}
        transfer={transfer}
        onClose={(sent) => {
          mainRow.setPrompt(null)
          if (sent) stopSelecting()
        }}
      />

      {/* The popup — see the doc comment above. Deliberately no
          `<Dialog.Portal>`: this whole app's test suite is SSR-string
          assertions (`renderToStaticMarkup`), and a portal's content renders
          into a real DOM node that plain server rendering never produces —
          it would silently vanish from every test despite `open` being
          true. `position: fixed` still positions against the viewport
          either way. */}
      <Dialog.Root open={openCategory !== null} onOpenChange={(open) => !open && setOpenCategory(null)}>
        <Dialog.Overlay className={cn('fixed inset-0 z-40 bg-black/45 transition-opacity', away && 'pointer-events-none opacity-0')} />
        <Dialog.Content
          ref={popupRef}
          // Fit the popup to its items: one chip is 92px wide with a 12px
          // gap, plus the 24px padding either side. Wider than the screen
          // allows (92vw) → the chips wrap into further rows.
          style={{ '--chip-row-width': `${(openCards?.length ?? 0) * 104 - 12 + 48}px` } as CSSProperties}
          className={cn(
            'fixed z-50 flex flex-col gap-md overflow-y-auto bg-surface p-lg shadow-elevation-2 focus:outline-none',
            'inset-0 mobile:inset-0 transition-opacity',
            // Stays mounted while it is out of the way: the drag that is going on started in it.
            away && 'pointer-events-none opacity-0',
            'md:inset-auto md:left-1/2 md:top-1/2 md:w-[min(max(640px,var(--chip-row-width)),92vw)] md:max-h-[85vh] md:-translate-x-1/2 md:-translate-y-1/2 md:rounded-lg',
          )}
        >
          {openCategory && openCards && openProgress && openCategoryDef && (
            <>
              <div className="flex items-start justify-between gap-md">
                <PanelHeader category={openCategoryDef} progress={openProgress} />
                <Dialog.Close asChild>
                  <button
                    type="button"
                    aria-label="Close"
                    className="flex size-[32px] shrink-0 items-center justify-center rounded-full text-ink-dim transition-colors hover:bg-bg hover:text-ink"
                  >
                    <X aria-hidden="true" className="size-[18px]" />
                  </button>
                </Dialog.Close>
              </div>
              <Dialog.Description className="sr-only">
                Choose an item from {openCategoryDef.label} to log for today.
              </Dialog.Description>
              {transfer.enabled && (
                <>
                  <TransferToolbar
                    selecting={selecting}
                    selectedCount={selected.size}
                    pasteCount={transfer.clipboard?.ids.length ?? 0}
                    busy={transfer.busy}
                    message={transfer.message}
                    onToggleSelecting={() => {
                      setSelecting((on) => !on)
                      setSelected(new Set())
                    }}
                    onPaste={() => void transfer.paste(openCategory)}
                    onCopy={() => {
                      transfer.copy(itemsFor([...selected]))
                      stopSelecting()
                    }}
                    onMoveTo={() => mainRow.setPrompt({ kind: 'choose', mode: 'move', items: itemsFor([...selected]), currentTileId: openCategory })}
                    onCopyTo={() => mainRow.setPrompt({ kind: 'choose', mode: 'copy', items: itemsFor([...selected]), currentTileId: openCategory })}
                    onMakeMain={() => mainRow.setPrompt({ kind: 'mainRow', items: itemsFor([...selected]) })}
                  />
                </>
              )}
              <div className={cn('item-chip-row', atCapacity && 'opacity-40')}>
                {openCards.map((card, index) => (
                  <ItemChip
                    key={card.name}
                    card={card}
                    color={colors.cardColor(card.name)}
                    locked={isCardLocked(card, activities, dismissed)}
                    atCapacity={atCapacity}
                    isDragging={chips.draggingIds.includes(card.name)}
                    onPick={() => {
                      onPickCard(card.name)
                      setOpenCategory(null)
                    }}
                    onToggleDismiss={() => onToggleDismiss(card.name)}
                    transfer={
                      transfer.enabled
                        ? {
                            selecting,
                            selected: selected.has(card.name),
                            onToggleSelect: () => toggleSelected(card.name),
                            drag: chips.itemProps(card.name),
                            held: chips.heldId === card.name,
                            marker: <InsertMarker drop={listDrop} index={index} count={openCards.length} gap={12} />,
                            menuOpen: menuFor === card.name,
                            onMenuOpenChange: (open) => setMenuFor(open ? card.name : null),
                            menuItems: (
                              <ActivityMenuItems
                                count={targetNames(card.name).length}
                                onCopy={() => {
                                  setMenuFor(null)
                                  transfer.copy(itemsFor(targetNames(card.name)))
                                }}
                                onMoveTo={() => {
                                  setMenuFor(null)
                                  mainRow.setPrompt({ kind: 'choose', mode: 'move', items: itemsFor(targetNames(card.name)), currentTileId: openCategory })
                                }}
                                onCopyTo={() => {
                                  setMenuFor(null)
                                  mainRow.setPrompt({ kind: 'choose', mode: 'copy', items: itemsFor(targetNames(card.name)), currentTileId: openCategory })
                                }}
                                onMakeMain={() => {
                                  setMenuFor(null)
                                  mainRow.setPrompt({ kind: 'mainRow', items: itemsFor(targetNames(card.name)) })
                                }}
                                onSelect={
                                  selecting
                                    ? undefined
                                    : () => {
                                        setMenuFor(null)
                                        setSelecting(true)
                                        setSelected(new Set([card.name]))
                                      }
                                }
                              />
                            ),
                          }
                        : undefined
                    }
                  />
                ))}
              </div>
            </>
          )}
        </Dialog.Content>
      </Dialog.Root>
    </div>
  )
}

function PanelHeader({ category, progress }: { category: Category; progress: TileProgress }) {
  const Icon = category.icon
  return (
    <div className="flex items-center gap-sm">
      {/* The connector — repeats the active tile's own icon, so the dialog
          unambiguously belongs to it. */}
      <span
        aria-hidden="true"
        className="flex size-[28px] shrink-0 items-center justify-center rounded-full bg-inv-bg text-inv-ink"
      >
        <Icon className="size-[15px]" />
      </span>
      {/* `asChild` hands the heading element itself to Radix so the dialog
          gets a real `aria-labelledby`-linked accessible name, same visual
          markup as before. */}
      <Dialog.Title asChild>
        <h3 className="text-meta font-semibold text-ink">{category.label}</h3>
      </Dialog.Title>
      {progress.done > 0 && (
        <p role="status" className="text-note font-medium text-ink-dim">
          {describeProgress(progress)} for today.
        </p>
      )}
    </div>
  )
}

function Tile({
  category,
  color,
  progress,
  isActive,
  hiddenFromAT,
  onToggle,
  drag,
  held = false,
  dragging = false,
  dropHere = false,
  marker,
  menu,
  onOpenMenu,
}: {
  category: Category
  /** User-chosen colour (Classic edit mode), or null for the monochrome default. */
  color: string | null
  progress: TileProgress
  isActive: boolean
  hiddenFromAT: boolean
  onToggle: () => void
  /** Copy / move support; absent without a backend. */
  drag?: ReturnType<PointerReorder['itemProps']>
  held?: boolean
  dragging?: boolean
  /** A dragged activity would join this tile if let go now. */
  dropHere?: boolean
  marker?: ReactNode
  menu?: ReactNode
  onOpenMenu?: () => void
}) {
  const Icon = category.icon
  const locked = isTileLocked(progress)
  // A real proportional gauge — done/total, not a fixed decorative value.
  const fillPct = progress.total > 0 ? Math.round((progress.done / progress.total) * 100) : 0

  return (
    <div
      ref={drag?.ref}
      onPointerDown={drag?.onPointerDown}
      onClickCapture={drag?.onClickCapture}
      onContextMenu={onOpenMenu && ((event) => openMenuFromEvent(event, onOpenMenu))}
      // The tile looks tappable, not draggable: only a form tile moves, and only once it is pulled.
      style={drag && { ...drag.style, cursor: undefined }}
      {...{ [DROP_TILE_ATTR]: category.id }}
      className={cn('relative flex-1 min-w-0 rounded-lg transition-transform', held && 'scale-[0.97]', dragging && 'opacity-40')}
    >
      {marker}
      {menu}
      <button
        type="button"
        tabIndex={hiddenFromAT ? -1 : undefined}
        aria-hidden={hiddenFromAT || undefined}
        aria-pressed={isActive}
        onClick={onToggle}
        aria-label={`${category.label}, ${describeProgress(progress)}`}
        className={cn(
          'relative flex h-full min-h-[88px] w-full cursor-pointer flex-col items-center gap-sm overflow-hidden',
          'rounded-lg border bg-bg px-xs py-sm transition-colors',
          'hover:border-ink',
          // Active: an ink ring, exactly the same treatment a selected chip
          // uses elsewhere — no colour swap, no separate accent hue.
          isActive || dropHere ? 'border-ink shadow-[0_0_0_1px_var(--ink)]' : 'border-line',
          dropHere && 'shadow-[0_0_0_3px_var(--ink)]',
        )}
        style={colorTintStyle(color, { border: !isActive && !dropHere })}
      >
        <Icon aria-hidden="true" className="size-[20px] shrink-0 text-ink" />
        <span
          aria-hidden="true"
          className="flex w-full flex-1 items-center justify-center text-center text-micro font-bold leading-tight text-ink"
        >
          <span className="min-w-0 max-w-full break-words hyphens-auto">{category.label}</span>
        </span>

        {/* Section B — a flat progress bar (fill width = done/total)
            replaces the old water-fill gauge. Always rendered, even at 0%,
            matching the reference implementation's own track/fill pair. */}
        <span aria-hidden="true" className="h-[4px] w-full overflow-hidden rounded-full bg-line">
          <span
            className="block h-full rounded-full bg-ink"
            style={{ width: `${fillPct}%`, ...(color ? { background: color } : {}) }}
          />
        </span>

        {locked && (
          <span
            aria-hidden="true"
            className="absolute left-xs top-xs flex size-[16px] items-center justify-center rounded-full bg-surface text-ink"
          >
            <CheckCircle2 className="size-[13px]" strokeWidth={2.5} />
          </span>
        )}
      </button>
    </div>
  )
}

interface ChipTransfer {
  /** The list is in "Select" mode: tapping a chip ticks it instead of logging it. */
  selecting: boolean
  selected: boolean
  onToggleSelect: () => void
  drag: ReturnType<PointerReorder['itemProps']>
  held: boolean
  marker: ReactNode
  menuOpen: boolean
  onMenuOpenChange: (open: boolean) => void
  menuItems: ReactNode
}

function ItemChip({
  card,
  color,
  locked,
  atCapacity,
  isDragging,
  onPick,
  onToggleDismiss,
  transfer,
}: {
  card: ActivityCard
  color: string | null
  locked: boolean
  atCapacity: boolean
  isDragging: boolean
  onPick: () => void
  onToggleDismiss: () => void
  /** Copy / move support; absent without a backend. */
  transfer?: ChipTransfer
}) {
  const Icon = card.icon
  const selecting = transfer?.selecting ?? false
  const hiddenFromAT = (locked && !selecting) || atCapacity
  const drag = transfer?.drag

  return (
    <div
      ref={drag?.ref}
      className={cn('relative shrink-0 transition-transform', transfer?.held && 'scale-[0.95]')}
      style={drag && { ...drag.style, cursor: undefined }}
      {...{ [CHIP_ATTR]: card.name }}
      onPointerDown={drag?.onPointerDown}
      onClickCapture={drag?.onClickCapture}
      onContextMenu={transfer && ((event) => openMenuFromEvent(event, () => transfer.onMenuOpenChange(true)))}
    >
      {transfer?.marker}
      <button
        type="button"
        disabled={locked && !selecting}
        tabIndex={hiddenFromAT ? -1 : undefined}
        aria-hidden={hiddenFromAT || undefined}
        aria-pressed={selecting ? transfer?.selected : undefined}
        onClick={() => {
          if (selecting) transfer?.onToggleSelect()
          else onPick()
        }}
        aria-label={card.children?.length ? `${card.name}, ${card.children.length} options` : card.name}
        className={cn(
          'relative flex aspect-square w-[92px] shrink-0 cursor-pointer flex-col items-center justify-center gap-xs',
          'rounded-lg border border-line bg-bg p-xs transition-colors',
          'hover:border-ink disabled:cursor-not-allowed',
          isDragging && 'scale-[0.96] opacity-40',
          transfer?.selected && 'border-ink shadow-[0_0_0_1px_var(--ink)]',
          // No per-item colour any more (Section A) — a locked item dims via
          // opacity alone, same as everywhere else "done" reads without a
          // colour swap.
          locked && 'opacity-40',
        )}
        style={colorTintStyle(color)}
      >
        <Icon aria-hidden="true" className="size-[20px] shrink-0 text-ink" />
        <span aria-hidden="true" className="w-full truncate px-px text-center text-micro font-semibold text-ink">
          {card.name}
        </span>

        {!!card.children?.length && (
          <span
            aria-hidden="true"
            className="absolute right-xs top-xs flex size-[18px] items-center justify-center rounded-full bg-surface text-nano font-extrabold text-ink"
          >
            {card.children.length}
          </span>
        )}

        {locked && !selecting && (
          <span aria-hidden="true" className="absolute inset-0 flex items-center justify-center rounded-lg bg-surface/60">
            <CheckCircle2 className="size-[24px] text-ink" strokeWidth={2.25} />
          </span>
        )}

        {transfer?.selected && (
          <span
            aria-hidden="true"
            className="absolute bottom-xs left-xs flex size-[18px] items-center justify-center rounded-full bg-inv-bg text-inv-ink"
          >
            <SquareCheck className="size-[12px]" strokeWidth={3} />
          </span>
        )}
      </button>

      {!locked && !selecting && card.disappear.mode === 'manual' && (
        <button
          type="button"
          tabIndex={atCapacity ? -1 : undefined}
          aria-hidden={atCapacity || undefined}
          onClick={(event) => {
            event.stopPropagation()
            onToggleDismiss()
          }}
          aria-label={`Mark ${card.name} done for today`}
          className="absolute left-xs top-xs flex size-[18px] items-center justify-center rounded-full bg-surface text-ink-dim transition-colors hover:text-ink"
        >
          <Circle aria-hidden="true" className="size-[12px]" strokeWidth={2.5} />
        </button>
      )}

      {transfer && (
        <ActionMenu
          open={transfer.menuOpen}
          onOpenChange={transfer.onMenuOpenChange}
          label={`${card.name} actions`}
          trigger={
            <button
              type="button"
              data-reorder-ignore=""
              aria-label={`More actions for ${card.name}`}
              className="absolute bottom-xs right-xs flex size-[22px] items-center justify-center rounded-full bg-surface text-ink-dim transition-colors after:absolute after:-inset-[8px] hover:text-ink"
            >
              <MoreHorizontal aria-hidden="true" className="size-[14px]" />
            </button>
          }
        >
          {transfer.menuItems}
        </ActionMenu>
      )}
    </div>
  )
}
