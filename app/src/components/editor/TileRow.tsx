import { useEffect, useRef, useState, type CSSProperties, type DragEvent } from 'react'
import { EditableTileRow } from '@/components/editor/EditableTileRow'
import { CheckCircle2, Circle, Copy, CornerDownRight, Info, LayoutPanelTop, MoreHorizontal, MoveRight, SquareCheck, X } from 'lucide-react'
import * as Popover from '@radix-ui/react-popover'
import { MenuItem } from '@/components/ui/MenuItem'
import * as Dialog from '@radix-ui/react-dialog'
import { cardsForCategory, effectiveCategories, effectiveCategoryOrder } from '@/data/activities'
import { isCardLocked, tileProgress, isTileLocked, type TileProgress } from '@/domain/disappear'
import type { ActivityCard, ActivityList, Category, CategoryId } from '@/domain/types'
import { colorTintStyle } from '@/components/ui/colorStyles'
import { cn } from '@/lib/utils'
import { useActivityColors } from '@/state/useActivityColors'
import { useActivityTransfer } from '@/state/useActivityTransfer'
import {
  ACTIVITY_DRAG_TYPE,
  DropChoice,
  DropTargets,
  MainTileChoice,
  TileChooser,
  TransferToolbar,
  type TransferMode,
} from '@/components/editor/ActivityTransferUI'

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
  const [draggingCard, setDraggingCard] = useState<string | null>(null)
  const [openCategory, setOpenCategory] = useState<CategoryId | null>(null)
  const colors = useActivityColors()
  const transfer = useActivityTransfer()
  const [selecting, setSelecting] = useState(false)
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set())
  const [chooser, setChooser] = useState<{ mode: TransferMode; names: string[] } | null>(null)
  const [pendingDrop, setPendingDrop] = useState<{ tileId: string; names: string[] } | null>(null)
  const [menuFor, setMenuFor] = useState<string | null>(null)
  const [mainChoice, setMainChoice] = useState<string[] | null>(null)

  // Each tile's list starts clean: nothing selected, no chooser, no menu.
  useEffect(() => {
    setSelecting(false)
    setSelected(new Set())
    setChooser(null)
    setPendingDrop(null)
    setMenuFor(null)
    setMainChoice(null)
  }, [openCategory])

  const categories = effectiveCategories()
  const categoryOrder = effectiveCategoryOrder()
  const openCards = openCategory ? cardsForCategory(openCategory) : null
  const openProgress = openCards ? tileProgress(openCards, activities, dismissed) : null
  const openCategoryDef = openCategory ? categories[openCategory] : null

  function toggleTile(categoryId: CategoryId) {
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

  /** The activities an action applies to: every ticked one while selecting, otherwise just `name`. */
  function targetNames(name: string): string[] {
    return selecting && selected.has(name) ? [...selected] : [name]
  }

  function finishTransfer() {
    setSelected(new Set())
    setSelecting(false)
    setChooser(null)
    setPendingDrop(null)
    setMainChoice(null)
  }

  /** A direct (main) tile opens its one activity's form at once; a locked (done) one does nothing. */
  function pickDirect(categoryId: CategoryId) {
    const card = cardsForCategory(categoryId)[0]
    if (!card) {
      toggleTile(categoryId)
      return
    }
    if (!isCardLocked(card, activities, dismissed)) onPickCard(card.name)
  }

  function onDropOnMainRow(event: DragEvent) {
    event.preventDefault()
    const raw = event.dataTransfer.getData(ACTIVITY_DRAG_TYPE)
    try {
      const names = (JSON.parse(raw) as unknown[]).filter((n): n is string => typeof n === 'string')
      if (names.length > 0) setMainChoice(names)
    } catch {
      // not ours
    }
    setDraggingCard(null)
  }

  async function chooseTile(targetTileId: string) {
    if (!chooser || !openCategory) return
    const { mode, names } = chooser
    setChooser(null)
    if (mode === 'move') await transfer.moveTo(openCategory, names, targetTileId)
    else await transfer.copyTo(openCategory, names, targetTileId)
    finishTransfer()
  }

  function onDropOnTile(targetTileId: string, event: DragEvent) {
    event.preventDefault()
    const raw = event.dataTransfer.getData(ACTIVITY_DRAG_TYPE)
    if (!raw) return
    try {
      const names = (JSON.parse(raw) as unknown[]).filter((n): n is string => typeof n === 'string')
      if (names.length > 0) setPendingDrop({ tileId: targetTileId, names })
    } catch {
      // not ours
    }
    setDraggingCard(null)
  }

  /**
   * Ctrl/Cmd+C copies the focused (or ticked) activities; Ctrl/Cmd+V pastes into the open tile. Listens on
   * the window while a tile is open, so paste works straight after opening it, without first focusing a chip.
   */
  useEffect(() => {
    if (!transfer.enabled || !openCategory) return
    const tileId = openCategory
    function onKeyDown(event: globalThis.KeyboardEvent) {
      if (!(event.ctrlKey || event.metaKey) || event.altKey) return
      const target = event.target as HTMLElement | null
      if (target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))) return
      if (event.key.toLowerCase() === 'c') {
        const name = target?.closest<HTMLElement>('[data-activity-name]')?.dataset.activityName
        const names = selecting && selected.size > 0 ? [...selected] : name ? [name] : []
        if (names.length === 0) return
        event.preventDefault()
        transfer.copy(tileId, names)
      } else if (event.key.toLowerCase() === 'v' && transfer.clipboard) {
        event.preventDefault()
        void transfer.paste(tileId)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [transfer, openCategory, selecting, selected])

  return (
    <div>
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

      <div className={cn('tile-row', atCapacity && 'opacity-40')}>
        {categoryOrder.map((categoryId) => {
          const category = categories[categoryId]
          const progress = tileProgress(cardsForCategory(categoryId), activities, dismissed)
          const isActive = openCategory === categoryId
          return (
            <Tile
              key={categoryId}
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

      {/* The popup — see the doc comment above. Deliberately no
          `<Dialog.Portal>`: this whole app's test suite is SSR-string
          assertions (`renderToStaticMarkup`), and a portal's content renders
          into a real DOM node that plain server rendering never produces —
          it would silently vanish from every test despite `open` being
          true. `position: fixed` still positions against the viewport
          either way. */}
      <Dialog.Root open={openCategory !== null} onOpenChange={(open) => !open && setOpenCategory(null)}>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/45" />
        <Dialog.Content
          // Fit the popup to its items: one chip is 92px wide with a 12px
          // gap, plus the 24px padding either side. Wider than the screen
          // allows (92vw) → the chips wrap into further rows.
          style={{ '--chip-row-width': `${(openCards?.length ?? 0) * 104 - 12 + 48}px` } as CSSProperties}
          className={cn(
            'fixed z-50 flex flex-col gap-md overflow-y-auto bg-surface p-lg shadow-elevation-2 focus:outline-none',
            'inset-0 mobile:inset-0',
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
                      transfer.copy(openCategory, [...selected])
                      finishTransfer()
                    }}
                    onMoveTo={() => setChooser({ mode: 'move', names: [...selected] })}
                    onCopyTo={() => setChooser({ mode: 'copy', names: [...selected] })}
                    onMakeMain={() => setMainChoice([...selected])}
                  />
                  {mainChoice && (
                    <MainTileChoice
                      count={mainChoice.length}
                      busy={transfer.busy}
                      onCancel={() => setMainChoice(null)}
                      onCopy={() => {
                        const names = mainChoice
                        setMainChoice(null)
                        void transfer.makeMainTiles(openCategory, names, 'copy').then(finishTransfer)
                      }}
                      onMove={() => {
                        const names = mainChoice
                        setMainChoice(null)
                        void transfer.makeMainTiles(openCategory, names, 'move').then(finishTransfer)
                      }}
                    />
                  )}
                  {chooser && (
                    <TileChooser
                      mode={chooser.mode}
                      count={chooser.names.length}
                      tiles={transfer.tiles}
                      currentTileId={openCategory}
                      busy={transfer.busy}
                      onChoose={(tileId) => void chooseTile(tileId)}
                      onCancel={() => setChooser(null)}
                    />
                  )}
                  {draggingCard && !pendingDrop && (
                    <DropTargets
                      tiles={transfer.tiles}
                      currentTileId={openCategory}
                      onDropOn={onDropOnTile}
                      onDropOnMainRow={onDropOnMainRow}
                    />
                  )}
                  {pendingDrop && (
                    <DropChoice
                      count={pendingDrop.names.length}
                      tileLabel={transfer.tiles.find((t) => t.id === pendingDrop.tileId)?.label ?? 'that tile'}
                      busy={transfer.busy}
                      onMove={() => {
                        const drop = pendingDrop
                        setPendingDrop(null)
                        void transfer.moveTo(openCategory, drop.names, drop.tileId).then(finishTransfer)
                      }}
                      onCopy={() => {
                        const drop = pendingDrop
                        setPendingDrop(null)
                        void transfer.copyTo(openCategory, drop.names, drop.tileId).then(finishTransfer)
                      }}
                      onCancel={() => setPendingDrop(null)}
                    />
                  )}
                </>
              )}
              {/* eslint-disable-next-line jsx-a11y/no-static-element-interactions -- keyboard shortcuts for the whole list */}
              <div className={cn('item-chip-row', atCapacity && 'opacity-40')}>
                {openCards.map((card) => (
                  <ItemChip
                    key={card.name}
                    card={card}
                    color={colors.cardColor(card.name)}
                    locked={isCardLocked(card, activities, dismissed)}
                    atCapacity={atCapacity}
                    isDragging={draggingCard === card.name}
                    onPick={() => {
                      onPickCard(card.name)
                      setOpenCategory(null)
                    }}
                    onToggleDismiss={() => onToggleDismiss(card.name)}
                    onDragStart={() => setDraggingCard(card.name)}
                    onDragEnd={() => setDraggingCard(null)}
                    dragNames={() => targetNames(card.name)}
                    transfer={
                      transfer.enabled
                        ? {
                            selecting,
                            selected: selected.has(card.name),
                            onToggleSelect: () => toggleSelected(card.name),
                            menuOpen: menuFor === card.name,
                            onMenuOpenChange: (open) => setMenuFor(open ? card.name : null),
                            onCopy: () => transfer.copy(openCategory, targetNames(card.name)),
                            onMoveTo: () => setChooser({ mode: 'move', names: targetNames(card.name) }),
                            onCopyTo: () => setChooser({ mode: 'copy', names: targetNames(card.name) }),
                            onMakeMain: () => setMainChoice(targetNames(card.name)),
                            onSelect: () => {
                              setSelecting(true)
                              setSelected(new Set([card.name]))
                            },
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
}: {
  category: Category
  /** User-chosen colour (Classic edit mode), or null for the monochrome default. */
  color: string | null
  progress: TileProgress
  isActive: boolean
  hiddenFromAT: boolean
  onToggle: () => void
}) {
  const Icon = category.icon
  const locked = isTileLocked(progress)
  // A real proportional gauge — done/total, not a fixed decorative value.
  const fillPct = progress.total > 0 ? Math.round((progress.done / progress.total) * 100) : 0

  return (
    <div className="relative flex-1 min-w-0">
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
          isActive ? 'border-ink shadow-[0_0_0_1px_var(--ink)]' : 'border-line',
        )}
        style={colorTintStyle(color, { border: !isActive })}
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
  menuOpen: boolean
  onMenuOpenChange: (open: boolean) => void
  onCopy: () => void
  onMoveTo: () => void
  onCopyTo: () => void
  onMakeMain: () => void
  onSelect: () => void
}

/** How long a press must last to open the chip's menu on a touch screen. */
const LONG_PRESS_MS = 500

function ItemChip({
  card,
  color,
  locked,
  atCapacity,
  isDragging,
  onPick,
  onToggleDismiss,
  onDragStart,
  onDragEnd,
  dragNames,
  transfer,
}: {
  card: ActivityCard
  color: string | null
  locked: boolean
  atCapacity: boolean
  isDragging: boolean
  onPick: () => void
  onToggleDismiss: () => void
  onDragStart: () => void
  onDragEnd: () => void
  /** The activities a drag of this chip carries: it alone, or every ticked chip when it is one of them. */
  dragNames: () => string[]
  /** Copy / move support; absent without a backend. */
  transfer?: ChipTransfer
}) {
  const Icon = card.icon
  const selecting = transfer?.selecting ?? false
  const hiddenFromAT = (locked && !selecting) || atCapacity
  const pressTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const longPressed = useRef(false)

  function cancelPress() {
    if (pressTimer.current) clearTimeout(pressTimer.current)
    pressTimer.current = null
  }

  return (
    <div
      className="relative shrink-0"
      data-activity-name={card.name}
      onContextMenu={
        transfer
          ? (event) => {
              event.preventDefault()
              transfer.onMenuOpenChange(true)
            }
          : undefined
      }
      onPointerDown={
        transfer
          ? () => {
              // Hold to open the menu (touch, pen and mouse alike); the menu button and right-click do the same.
              longPressed.current = false
              cancelPress()
              pressTimer.current = setTimeout(() => {
                longPressed.current = true
                transfer.onMenuOpenChange(true)
              }, LONG_PRESS_MS)
            }
          : undefined
      }
      onPointerUp={cancelPress}
      onPointerLeave={cancelPress}
      onPointerCancel={cancelPress}
    >
      <button
        type="button"
        draggable={!locked}
        disabled={locked && !selecting}
        tabIndex={hiddenFromAT ? -1 : undefined}
        aria-hidden={hiddenFromAT || undefined}
        aria-pressed={selecting ? transfer?.selected : undefined}
        onClick={() => {
          if (longPressed.current) {
            longPressed.current = false
            return
          }
          if (selecting) transfer?.onToggleSelect()
          else onPick()
        }}
        onDragStart={(event) => {
          const names = dragNames()
          event.dataTransfer.setData('text/plain', card.name)
          event.dataTransfer.setData(ACTIVITY_DRAG_TYPE, JSON.stringify(names))
          event.dataTransfer.effectAllowed = 'copyMove'
          cancelPress()
          onDragStart()
        }}
        onDragEnd={onDragEnd}
        aria-label={card.children?.length ? `${card.name}, ${card.children.length} options` : card.name}
        className={cn(
          'relative flex aspect-square w-[92px] shrink-0 cursor-grab flex-col items-center justify-center gap-xs',
          'rounded-lg border border-line bg-bg p-xs transition-colors',
          'hover:border-ink active:cursor-grabbing disabled:cursor-not-allowed',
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

      {transfer && !selecting && (
        <Popover.Root open={transfer.menuOpen} onOpenChange={transfer.onMenuOpenChange}>
          <Popover.Trigger asChild>
            <button
              type="button"
              aria-label={`More actions for ${card.name}`}
              className="absolute bottom-xs right-xs flex size-[22px] items-center justify-center rounded-full bg-surface text-ink-dim transition-colors hover:text-ink"
            >
              <MoreHorizontal aria-hidden="true" className="size-[14px]" />
            </button>
          </Popover.Trigger>
          <Popover.Portal>
            <Popover.Content
              align="end"
              sideOffset={6}
              className="z-[60] flex w-[190px] flex-col rounded-md border border-line bg-surface p-xs shadow-elevation-2"
            >
              <MenuItem icon={<Copy aria-hidden="true" className="size-[14px]" />} onSelect={() => { transfer.onMenuOpenChange(false); transfer.onCopy() }}>
                Copy
              </MenuItem>
              <MenuItem icon={<MoveRight aria-hidden="true" className="size-[14px]" />} onSelect={() => { transfer.onMenuOpenChange(false); transfer.onMoveTo() }}>
                Move to…
              </MenuItem>
              <MenuItem icon={<CornerDownRight aria-hidden="true" className="size-[14px]" />} onSelect={() => { transfer.onMenuOpenChange(false); transfer.onCopyTo() }}>
                Copy to…
              </MenuItem>
              <MenuItem icon={<LayoutPanelTop aria-hidden="true" className="size-[14px]" />} onSelect={() => { transfer.onMenuOpenChange(false); transfer.onMakeMain() }}>
                Make a main tile…
              </MenuItem>
              <MenuItem icon={<SquareCheck aria-hidden="true" className="size-[14px]" />} onSelect={() => { transfer.onMenuOpenChange(false); transfer.onSelect() }}>
                Select
              </MenuItem>
            </Popover.Content>
          </Popover.Portal>
        </Popover.Root>
      )}
    </div>
  )
}
