import { useEffect, useRef, useState } from 'react'
import { Pencil, X } from 'lucide-react'
import type { TileDto } from '@/api/tiles'
import { ActivityEditView } from '@/components/editor/ActivityEditView'
import { AddNameRow, RowIconButton } from '@/components/editor/ActivityRows'
import { ActivityCardGrid } from '@/components/editor/ActivityCardGrid'
import type { MainRow } from '@/components/editor/useMainRow'
import { ActionMenu } from '@/components/ui/ActionMenu'
import { SpaceMenu, TransferMenu } from '@/components/ui/TransferMenu'
import { HiddenInSettingsLink } from '@/components/settings/HiddenItemsPanel'
import { TileForm } from '@/components/editor/TileForm'
import { ColorPicker } from '@/components/ui/ColorPicker'
import { useCopyPasteKeys } from '@/components/ui/useCopyPasteKeys'
import { pasteTargetClass } from '@/components/ui/usePasteTarget'
import { spaceClass, useSpaceMenu } from '@/components/ui/useSpaceMenu'
import { countOf } from '@/domain/transferWords'
import type { Point, RowDrop } from '@/domain/dropTargets'
import { Button } from '@/components/ui/button'
import type { TransferItem, UseActivityTransferResult } from '@/state/useActivityTransfer'
import { effectiveActivityColor } from '@/domain/colors'
import { childrenOf, isTopLevelNameTaken } from '@/domain/pickerHierarchy'
import { colorTintStyle } from '@/components/ui/colorStyles'
import { resolveIcon } from '@/lib/iconRegistry'
import { cn } from '@/lib/utils'
import type { UseActivityFieldsResult } from '@/state/useActivityFields'
import type { UseActivityHierarchyResult } from '@/state/useActivityHierarchy'
import type { UseTilesResult } from '@/state/useTiles'

/**
 * The content of a tile's edit window: rename the tile and pick its colour (the
 * only two tile-level edits), then its activities as draggable square cards. A row's pencil drills into that activity's own
 * editor (`ActivityEditView`) inside the same popover, with a back button. While the window is open,
 * its list is where a paste goes.
 */
export function TileEditPanel({
  tile,
  tiles,
  activities,
  activityFields,
  onClose,
  transfer,
  mainRow,
  rowDrop,
}: {
  tile: TileDto
  tiles: Pick<UseTilesResult, 'renameTile' | 'setTileColor' | 'tiles'>
  activities: UseActivityHierarchyResult
  activityFields: UseActivityFieldsResult
  onClose: () => void
  transfer: UseActivityTransferResult
  mainRow: Pick<MainRow, 'choose' | 'pasteInto'>
  /** The main row behind this window, for an activity dragged out of it. */
  rowDrop: { over: (point: Point) => RowDrop | null; release: (items: TransferItem[], drop: RowDrop | null, copy: boolean) => void }
}) {
  const [openActivityId, setOpenActivityId] = useState<string | null>(null)
  const [renaming, setRenaming] = useState(false)
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const listRef = useRef<HTMLElement>(null)
  const rows = activities.activities
  const openActivity = openActivityId ? rows.find((a) => a.id === openActivityId) ?? null : null

  /** A form tile's own activity travels as the tile; anything else as an activity of this list. */
  const itemsFor = (ids: readonly string[]): TransferItem[] => {
    if (tile.direct) {
      const item = transfer.mainTileItem(tile.id)
      return item ? [item] : []
    }
    return rows.flatMap((row) => (ids.includes(row.id) ? [{ id: row.id, name: row.name, mainTileId: null }] : []))
  }

  const pasteCount = transfer.enabled ? (transfer.clipboard?.ids.length ?? 0) : 0
  const canPaste = pasteCount > 0 && !transfer.busy
  const pasting = countOf(pasteCount, 'activity')
  const paste = canPaste ? () => mainRow.pasteInto(tile.id) : undefined
  const space = useSpaceMenu(transfer.enabled)

  useCopyPasteKeys({
    enabled: transfer.enabled && openActivityId === null,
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

  // The open activity vanished (deleted elsewhere): fall back to the tile.
  useEffect(() => {
    if (openActivityId && !openActivity) setOpenActivityId(null)
  }, [openActivityId, openActivity])

  if (openActivity) {
    const parent = openActivity.parentId ? rows.find((a) => a.id === openActivity.parentId) : null
    return (
      <ActivityEditView
        key={openActivity.id}
        activity={openActivity}
        tileId={tile.id}
        backLabel={parent ? parent.name : tile.label}
        tileLabel={tile.label}
        tiles={tiles.tiles}
        activities={activities}
        activityFields={activityFields}
        onBack={() => setOpenActivityId(parent ? parent.id : null)}
        onOpen={setOpenActivityId}
        onClose={onClose}
      />
    )
  }

  const Icon = resolveIcon(tile.iconKey)
  const { visible, hidden } = childrenOf(rows, null, tile.id)
  return (
    <>
      {renaming ? (
        <TileForm
          initialLabel={tile.label}
          initialIcon={tile.iconKey}
          onSave={(label, iconKey) => {
            tiles.renameTile(tile.id, label, iconKey)
            setRenaming(false)
          }}
          onCancel={() => setRenaming(false)}
        />
      ) : (
        <div className="flex items-center justify-between gap-sm">
          <div className="flex min-w-0 items-center gap-xs">
            <span
              className="mr-xs flex size-chip shrink-0 items-center justify-center rounded-sm bg-surface-2 text-ink"
              style={colorTintStyle(tile.color ?? null, { border: false })}
            >
              <Icon aria-hidden="true" className="size-[16px]" />
            </span>
            <h3 className="truncate text-btn font-semibold text-ink">{tile.label}</h3>
            <RowIconButton label={`Rename ${tile.label}`} onClick={() => setRenaming(true)}>
              <Pencil aria-hidden="true" className="size-[14px]" />
            </RowIconButton>
            <div className="ml-sm">
              <ColorPicker compact value={tile.color ?? null} onChange={(color) => tiles.setTileColor(tile.id, color)} inheritedLabel="No colour" />
            </div>
          </div>
          <RowIconButton label="Close" onClick={onClose}>
            <X aria-hidden="true" className="size-[16px]" />
          </RowIconButton>
        </div>
      )}

      {tile.direct && (
        <section aria-label="Main tile" className="flex flex-col gap-sm">
          <p className="text-note text-ink-dim">
            This is a main tile: it opens its one activity’s form straight away.
          </p>
          <Button
            type="button"
            variant="outline"
            disabled={!transfer.enabled || transfer.busy}
            onClick={() => mainRow.choose('move', itemsFor([]), tile.id)}
          >
            Remove from main row…
          </Button>
        </section>
      )}

      <section
        ref={listRef}
        aria-label="Activities"
        aria-busy={transfer.busy}
        {...space.spaceProps(tile.id)}
        data-paste-target={pasteCount > 0 ? '' : undefined}
        className={cn('flex min-h-[160px] flex-col gap-sm', spaceClass, pasteCount > 0 && pasteTargetClass)}
      >
        <h4 className="flex min-h-[44px] items-center text-caption font-bold uppercase tracking-tag text-ink-dim">Activities</h4>
        {space.menu && (
          <ActionMenu open at={space.menu.at} onOpenChange={(open) => !open && space.closeMenu()} label={`${tile.label} actions`}>
            <SpaceMenu pasting={pasting} onPaste={paste} onDone={space.closeMenu} />
          </ActionMenu>
        )}
        <ActivityCardGrid
          rows={visible}
          emptyText="No activities yet. Add the first one below."
          colorFor={(row) => effectiveActivityColor(rows, tiles.tiles, row.id)}
          onOpen={setOpenActivityId}
          onReorder={(ids, moved) =>
            void transfer.reorderList(
              ids,
              rows.filter((row) => moved.includes(row.id)).map((row) => row.name),
            )
          }
          onHide={activities.hideActivity}
          onSelectionChange={setSelectedIds}
          rowDrop={
            transfer.enabled ? { over: rowDrop.over, release: (ids, drop, copy) => rowDrop.release(itemsFor(ids), drop, copy) } : undefined
          }
          onCopyHere={transfer.enabled && !tile.direct ? (ids) => void transfer.send(itemsFor(ids), tile.id, 'copy') : undefined}
          menuFor={
            transfer.enabled
              ? (ids, close) => (
                  <TransferMenu
                    selection={ids.length > 1 ? countOf(ids.length, 'activity') : null}
                    pasting={pasting}
                    onCopy={() => transfer.copy(itemsFor(ids))}
                    onPaste={paste}
                    onMoveTo={() => mainRow.choose('move', itemsFor(ids), tile.id)}
                    onCopyTo={() => mainRow.choose('copy', itemsFor(ids), tile.id)}
                    onDone={close}
                  />
                )
              : undefined
          }
        />
        {!tile.direct && (
          <AddNameRow
            label="New activity name"
            placeholder="New activity"
            validate={(name) =>
              isTopLevelNameTaken(rows, name) ? `You already have a top-level activity named “${name}”. Pick a different name.` : null
            }
            onAdd={(name) => activities.addActivity({ name, tileId: tile.id })}
          />
        )}
        <HiddenInSettingsLink count={hidden.length} noun="activity" />
      </section>
    </>
  )
}
