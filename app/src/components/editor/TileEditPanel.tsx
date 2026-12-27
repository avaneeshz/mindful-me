import { useEffect, useState } from 'react'
import { Pencil, X } from 'lucide-react'
import type { TileDto } from '@/api/tiles'
import { ActivityEditView } from '@/components/editor/ActivityEditView'
import { AddNameRow, RowIconButton } from '@/components/editor/ActivityRows'
import { EditableCardList } from '@/components/editor/EditableCardList'
import type { MainRow } from '@/components/editor/useMainRow'
import { TileForm } from '@/components/editor/TileForm'
import { ColorPicker } from '@/components/ui/ColorPicker'
import type { Point, RowDrop } from '@/domain/dropTargets'
import { Button } from '@/components/ui/button'
import type { TransferItem, UseActivityTransferResult } from '@/state/useActivityTransfer'
import { effectiveActivityColor } from '@/domain/colors'
import { childrenOf, isTopLevelNameTaken } from '@/domain/pickerHierarchy'
import { colorTintStyle } from '@/components/ui/colorStyles'
import { resolveIcon } from '@/lib/iconRegistry'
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
  mainRow: Pick<MainRow, 'choose' | 'chooseForSubtypes' | 'pasteInto'>
  /** The main row behind this window, for what is dragged out of it. `ownTileId` is the tile it is already in. */
  rowDrop: { over: (point: Point, ownTileId: string | null) => RowDrop | null; release: (items: TransferItem[], drop: RowDrop | null, copy: boolean) => void }
}) {
  const [openActivityId, setOpenActivityId] = useState<string | null>(null)
  const [renaming, setRenaming] = useState(false)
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
        transfer={transfer}
        mainRow={mainRow}
        // Its own tile counts too: dropped there, a subtype becomes an activity of that tile.
        rowDrop={{ over: (point) => rowDrop.over(point, null), release: rowDrop.release }}
        onBack={() => setOpenActivityId(parent ? parent.id : null)}
        onOpen={setOpenActivityId}
        onClose={onClose}
      />
    )
  }

  const Icon = resolveIcon(tile.iconKey)
  const { visible, hidden } = childrenOf(rows, null, tile.id)
  const place = { tileId: tile.id }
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

      <EditableCardList
        title="Activities"
        place={place}
        placeName={tile.label}
        visible={visible}
        hidden={hidden}
        emptyText="No activities yet. Add the first one below."
        colorFor={(row) => effectiveActivityColor(rows, tiles.tiles, row.id)}
        itemsFor={itemsFor}
        onOpen={setOpenActivityId}
        onHide={activities.hideActivity}
        transfer={transfer}
        onPaste={() => mainRow.pasteInto(tile.id)}
        onSendTo={(mode, items) => mainRow.choose(mode, items, tile.id)}
        rowDrop={{ over: (point) => rowDrop.over(point, tile.id), release: rowDrop.release }}
        canCopyHere={!tile.direct}
      >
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
      </EditableCardList>
    </>
  )
}
