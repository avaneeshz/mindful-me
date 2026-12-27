import { useRef, useState, type ReactNode } from 'react'
import { Loader2, Pencil, Plus, Trash2 } from 'lucide-react'
import { EditOverlay } from '@/components/editor/EditOverlay'
import { TileEditPanel } from '@/components/editor/TileEditPanel'
import { TileForm } from '@/components/editor/TileForm'
import { resolveIcon } from '@/lib/iconRegistry'
import { colorTintStyle } from '@/components/ui/colorStyles'
import { usePickerData } from '@/state/PickerDataContext'
import { HiddenInSettingsLink } from '@/components/settings/HiddenItemsPanel'
import type { PointerReorder } from '@/components/ui/usePointerReorder'
import type { TileDto } from '@/api/tiles'
import { REORDER_ITEM_ATTR, useSelectableReorder } from '@/components/ui/useSelectableReorder'
import { ActionMenu, openMenuFromEvent } from '@/components/ui/ActionMenu'
import { DragStack } from '@/components/ui/DragStack'
import { pointedItem, useCopyPasteKeys } from '@/components/ui/useCopyPasteKeys'
import { InsertMarker, MainTileMenuItems, TransferPromptDialog } from '@/components/editor/ActivityTransferUI'
import { DROP_TILE_ATTR, useMainRow } from '@/components/editor/useMainRow'
import type { RowDrop } from '@/domain/dropTargets'
import { useActivityTransfer, type TransferItem } from '@/state/useActivityTransfer'
import { cn } from '@/lib/utils'

const NEW_TILE = 'new'
const LANE = 'tiles'

/**
 * The tile row while Edit mode is on. Same grid and tile size as the
 * everyday row, but each tile carries a pencil (top-left) and a bin
 * (top-right). Tap a tile to select it (it wobbles, "I can be moved"), tap
 * more to add them, then drag to reorder — the same select-and-drag the header
 * buttons and State Tiles use. A form tile can also be dropped onto another tile, to
 * join its list. The pencil opens the tile's editor as a popover
 * (sheet on a phone). Nothing about logging happens here. The bin hides a tile; hidden
 * tiles are restored from Settings → Hidden items.
 * Works entirely through `usePickerData` (the hooks), never the API.
 */
export function EditableTileRow() {
  const { tiles: tilesResult, activities, activityFields } = usePickerData()
  const [openId, setOpenId] = useState<string | null>(null)

  const ordered = [...tilesResult.tiles].sort((a, b) => a.sortOrder - b.sortOrder)
  const visibleAll = ordered.filter((t) => !t.hidden)
  const hidden = ordered.filter((t) => t.hidden)
  const byId = new Map(visibleAll.map((t) => [t.id, t]))

  const transfer = useActivityTransfer()
  const mainRow = useMainRow(transfer)
  const sectionRef = useRef<HTMLDivElement>(null)
  const [menuFor, setMenuFor] = useState<string | null>(null)
  /** An activity dragged out of the open tile's window has left it; the window steps aside. */
  const [windowAway, setWindowAway] = useState(false)

  const formItems = (ids: readonly string[]): TransferItem[] => ids.flatMap((id) => transfer.mainTileItem(id) ?? [])
  const { draggingIds, ghost, itemProps, isSelected, selectedIds, wobbles, toggleSelected } = useSelectableReorder<RowDrop>({
    lanes: [{ groupId: LANE, buttonIds: visibleAll.map((t) => t.id) }],
    enabled: true,
    onCommit: () => {},
    onHold: transfer.enabled ? setMenuFor : undefined,
    resolveDrop: (ids, point) =>
      mainRow.over(point, ids.length === 1 ? ids[0]! : null, transfer.enabled && formItems(ids).length === ids.length),
    onDropAt: (ids, drop) => {
      if (drop?.kind === 'insert') {
        mainRow.clearDrop()
        mainRow.reorder(ids, drop.index)
      } else {
        const target = drop?.id
        mainRow.release(formItems(ids.filter((id) => id !== target)), drop)
      }
    },
  })
  const visible = visibleAll

  useCopyPasteKeys({
    enabled: transfer.enabled && openId === null,
    scope: sectionRef,
    onCopy: () => {
      const pointed = sectionRef.current && pointedItem(sectionRef.current, DROP_TILE_ATTR)
      const ids = selectedIds.length > 0 ? selectedIds : pointed ? [pointed] : []
      if (ids.length === 0) return false
      const items = formItems(ids)
      if (items.length > 0) transfer.copy(items)
      else transfer.say('Open the tile with its pencil, then copy one of its activities.')
      return true
    },
    onPaste: () => {
      if (!transfer.clipboard || transfer.busy) return false
      const target = selectedIds[0] ?? (sectionRef.current && pointedItem(sectionRef.current, DROP_TILE_ATTR))
      if (target) void transfer.paste(target)
      else transfer.say('Select a tile, or point at one, then paste.')
      return true
    },
  })

  return (
    <div ref={sectionRef} className="flex flex-col gap-lg">
      {tilesResult.status === 'loading' && (
        <p className="flex items-center gap-sm text-caption text-ink-dim">
          <Loader2 aria-hidden="true" className="size-[14px] animate-spin" />
          Loading your tiles…
        </p>
      )}
      {tilesResult.error && (
        <p role="alert" className="text-caption text-ink-dim">
          {tilesResult.error}
        </p>
      )}

      <div ref={mainRow.rowRef} className="tile-row">
        {visible.map((tile, index) => (
          <EditTile
            key={tile.id}
            tile={tile}
            index={index}
            open={openId === tile.id}
            onOpenChange={(next) => setOpenId(next ? tile.id : null)}
            onHide={() => tilesResult.hideTile(tile.id)}
            selected={isSelected(tile.id)}
            wobbling={wobbles(tile.id)}
            dragging={draggingIds.includes(tile.id)}
            dropHere={mainRow.drop?.kind === 'into' && mainRow.drop.id === tile.id}
            away={openId === tile.id && windowAway}
            marker={<InsertMarker drop={mainRow.drop} index={index} count={visible.length} />}
            onOpenMenu={transfer.enabled ? () => setMenuFor(tile.id) : undefined}
            menu={
              transfer.enabled && (
                <ActionMenu open={menuFor === tile.id} onOpenChange={(open) => setMenuFor(open ? tile.id : null)} label={`${tile.label} actions`}>
                  <MainTileMenuItems tile={tile} index={index} transfer={transfer} onPrompt={mainRow.setPrompt} onDone={() => setMenuFor(null)} />
                </ActionMenu>
              )
            }
            drag={itemProps(tile.id)}
            onToggleSelected={() => toggleSelected(tile.id)}
          >
            <TileEditPanel
              tile={tile}
              tiles={tilesResult}
              activities={activities}
              activityFields={activityFields}
              onClose={() => setOpenId(null)}
              transfer={transfer}
              onPrompt={mainRow.setPrompt}
              rowDrop={{
                over: (point) => {
                  if (!windowAway) {
                    setWindowAway(true)
                    mainRow.rowRef.current?.scrollIntoView({ block: 'nearest' })
                  }
                  return mainRow.over(point, tile.id)
                },
                release: (items, drop) => {
                  setWindowAway(false)
                  if (drop) setOpenId(null)
                  mainRow.release(items, drop)
                },
              }}
            />
          </EditTile>
        ))}

        <EditOverlay
          open={openId === NEW_TILE}
          onOpenChange={(next) => setOpenId(next ? NEW_TILE : null)}
          label="Add a tile"
          anchor={
            <div className="relative min-w-0" data-reorder-ignore="">
              <button
                type="button"
                onClick={() => setOpenId(NEW_TILE)}
                className="flex aspect-square w-full cursor-pointer flex-col items-center justify-center gap-sm rounded-lg border border-dashed border-line bg-bg p-sm text-ink-dim transition-colors hover:border-ink hover:text-ink"
              >
                <Plus aria-hidden="true" className="size-[20px]" />
                <span className="text-micro font-bold">Add tile</span>
              </button>
            </div>
          }
        >
          <TileForm
            onSave={(label, iconKey) => {
              const created = tilesResult.addTile(label, iconKey)
              setOpenId(created.id)
            }}
            onCancel={() => setOpenId(null)}
          />
        </EditOverlay>
      </div>

      {transfer.message && openId === null && (
        <p role="status" className="text-caption font-medium text-ink">
          {transfer.message}
        </p>
      )}
      <DragStack ghost={ghost} label={ghost ? (byId.get(ghost.primaryId)?.label ?? '') : ''} />
      <TransferPromptDialog
        prompt={mainRow.prompt}
        transfer={transfer}
        onClose={(sent) => {
          mainRow.setPrompt(null)
          if (sent) setOpenId(null)
        }}
      />

      {visible.length === 0 && tilesResult.status === 'ready' && (
        <p className="text-caption text-ink-dim">No tiles yet. Add your first one.</p>
      )}

      <HiddenInSettingsLink count={hidden.length} noun="tile" />
    </div>
  )
}

function EditTile({
  tile,
  index,
  open,
  onOpenChange,
  onHide,
  selected,
  wobbling,
  dragging,
  dropHere,
  away,
  marker,
  menu,
  onOpenMenu,
  drag,
  onToggleSelected,
  children,
}: {
  tile: TileDto
  index: number
  open: boolean
  onOpenChange: (open: boolean) => void
  onHide: () => void
  selected: boolean
  wobbling: boolean
  dragging: boolean
  /** A dragged form tile or activity would join this tile if let go now. */
  dropHere: boolean
  away: boolean
  marker: ReactNode
  menu: ReactNode
  onOpenMenu?: () => void
  drag: ReturnType<PointerReorder['itemProps']>
  onToggleSelected: () => void
  children: ReactNode
}) {
  const Icon = resolveIcon(tile.iconKey)
  const badge =
    'absolute top-xs z-10 flex size-[24px] items-center justify-center rounded-full border border-line bg-surface text-ink-dim transition-colors hover:bg-inv-bg hover:text-inv-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink'
  const active = open || selected || dropHere
  return (
    <EditOverlay
      open={open}
      onOpenChange={onOpenChange}
      label={`Edit ${tile.label}`}
      variant="window"
      away={away}
      anchor={
        // The popover's anchor stays a plain, stable element; the drag wrapper (whose
        // ref the drag hook re-creates every render) sits inside it, never on it.
        <div className="relative min-w-0" {...{ [DROP_TILE_ATTR]: tile.id }}>
          {marker}
          {menu}
          <div
            ref={drag.ref}
            onClickCapture={drag.onClickCapture}
            onContextMenu={onOpenMenu && ((event) => openMenuFromEvent(event, onOpenMenu))}
            onPointerDown={drag.onPointerDown}
            style={drag.style}
            data-dragging={drag['data-dragging']}
            {...{ [REORDER_ITEM_ATTR]: '' }}
            aria-roledescription="draggable tile"
            className={cn(
              'relative min-w-0 select-none rounded-lg transition-opacity duration-200',
              selected && 'shadow-elevation-2',
              dragging && 'opacity-40',
            )}
          >
            {/* The wobble sits on this inner element, not the draggable one, so it never
                fights the drag's own transform. Only selected tiles wobble, and they hold
                still while being dragged. */}
            <div
              className={cn('rounded-lg transition-transform duration-200', wobbling && 'animate-jiggle')}
              style={{ animationDelay: `${-(index % 4) * 0.07 - (index % 3) * 0.05}s` }}
            >
              <button
                type="button"
                aria-label={`${tile.label} — select to move`}
                aria-pressed={selected}
                // A press (mouse or finger) is handled by the wrapper: a tap selects, a drag moves.
                // A click with no pointer (`detail` 0) is the keyboard, so Enter / Space select.
                onClick={(event) => {
                  if (event.detail === 0) onToggleSelected()
                }}
                className={cn(
                  'relative flex aspect-square w-full cursor-pointer flex-col items-center justify-center gap-sm overflow-hidden',
                  'rounded-lg border bg-bg p-sm transition-colors hover:border-ink',
                  'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink',
                  active ? 'border-ink shadow-[0_0_0_1px_var(--ink)]' : 'border-dashed border-line',
                  dropHere && 'shadow-[0_0_0_3px_var(--ink)]',
                )}
                style={colorTintStyle(tile.color, { border: !active })}
              >
                <Icon aria-hidden="true" className="size-[20px] shrink-0 text-ink" />
                <span aria-hidden="true" className="w-full line-clamp-2 px-xs text-center text-micro font-bold leading-tight text-ink">
                  {tile.label}
                </span>
              </button>
            </div>
            <span data-reorder-ignore="">
              {/* Edit on the top-left corner, Delete on the top-right — the same two corners as the header buttons. */}
              <button type="button" aria-label={`Edit ${tile.label} tile`} aria-expanded={open} onClick={() => onOpenChange(true)} className={cn(badge, 'left-xs')}>
                <Pencil aria-hidden="true" className="size-[12px]" />
              </button>
              <button type="button" aria-label={`Hide ${tile.label}`} onClick={onHide} className={cn(badge, 'right-xs')}>
                <Trash2 aria-hidden="true" className="size-[12px]" />
              </button>
            </span>
          </div>
        </div>
      }
    >
      {children}
    </EditOverlay>
  )
}
