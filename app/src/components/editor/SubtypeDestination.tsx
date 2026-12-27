import { useState } from 'react'
import { LayoutPanelTop } from 'lucide-react'
import { DestinationChooser, type Destination } from '@/components/ui/PromptWindow'
import type { TransferMode } from '@/domain/dropTargets'
import { childrenOf, isSamePlace, tileIdForActivity, type ActivityPlace, type ActivityRow, type LiveTile } from '@/domain/pickerHierarchy'
import { resolveIcon } from '@/lib/iconRegistry'

const MAIN_ROW = 'main-row'

/**
 * Where a subtype goes: the main row, a tile, or inside any activity. It looks into one place at a
 * time, starting in the tile the subtype is in, so there is never a long list to read.
 */
export function SubtypeDestination({
  title,
  mode,
  movingIds,
  from,
  tiles,
  rows,
  onMainRow,
  onPlace,
  onCancel,
}: {
  title: string
  mode: TransferMode
  movingIds: readonly string[]
  /** Where it is now: a move there would do nothing. */
  from: ActivityPlace
  tiles: readonly LiveTile[]
  rows: readonly ActivityRow[]
  onMainRow: () => void
  onPlace: (place: ActivityPlace) => void
  onCancel: () => void
}) {
  /** Null: the main row and all tiles. */
  const [place, setPlace] = useState<ActivityPlace | null>(() => {
    const tileId = 'tileId' in from ? from.tileId : tileIdForActivity(rows, from.parentId)
    return tileId && tiles.some((t) => t.id === tileId) ? { tileId } : null
  })
  const glyph = (iconKey: string | null) => {
    const Icon = resolveIcon(iconKey)
    return <Icon aria-hidden="true" className="size-[16px] shrink-0" />
  }

  const activity = place && 'parentId' in place ? rows.find((r) => r.id === place.parentId) : undefined
  const tile = place && 'tileId' in place ? tiles.find((t) => t.id === place.tileId) : undefined
  if (!place || (!activity && !tile)) {
    const destinations: Destination[] = [
      { id: MAIN_ROW, label: 'Main row', hint: 'As its own tile', icon: <LayoutPanelTop aria-hidden="true" className="size-[16px] shrink-0" /> },
      ...tiles.map((t) => ({ id: t.id, label: t.label, hint: t.direct ? 'Form' : undefined, icon: glyph(t.iconKey), opens: true })),
    ]
    return (
      <DestinationChooser
        title={title}
        destinations={destinations}
        onChoose={(id) => (id === MAIN_ROW ? onMainRow() : setPlace({ tileId: id }))}
        onCancel={onCancel}
      />
    )
  }

  const parent = activity?.parentId ? rows.find((r) => r.id === activity.parentId) : undefined
  const up: ActivityPlace | null = parent ? { parentId: parent.id } : activity?.tileId ? { tileId: activity.tileId } : null
  const inside = childrenOf(rows, activity?.id ?? null, tile?.id ?? '').visible.filter((row) => !movingIds.includes(row.id))
  const label = activity?.name ?? tile!.label
  const isThere = mode === 'move' && isSamePlace(place, from)
  return (
    <DestinationChooser
      title={title}
      back={{ label: up ? ('tileId' in up ? (tiles.find((t) => t.id === up.tileId)?.label ?? 'Back') : parent!.name) : 'All tiles', onSelect: () => setPlace(up) }}
      here={isThere ? { label: `It is in ${label} now` } : { label: `Put it in ${label}`, onSelect: () => onPlace(place) }}
      destinations={inside.map((row) => ({ id: row.id, label: row.name, icon: glyph(row.iconKey), opens: true }))}
      note={tile?.direct ? `${tile.label} opens a form now. It will open a list with both.` : undefined}
      onChoose={(id) => setPlace({ parentId: id })}
      onCancel={onCancel}
    />
  )
}
