import type { ReactNode } from 'react'
import { ClipboardPaste, Copy, CornerDownRight, LayoutPanelTop, MoveRight } from 'lucide-react'
import type { TileDto } from '@/api/tiles'
import { Button } from '@/components/ui/button'
import { describeActivityCount } from '@/domain/activityClipboard'
import { resolveIcon } from '@/lib/iconRegistry'
import { cn } from '@/lib/utils'

/** Drag payload carrying the names of the dragged activities (the open tile is the source). */
export const ACTIVITY_DRAG_TYPE = 'application/x-mindful-activities'

export type TransferMode = 'move' | 'copy'

/** A row of tiles to pick a destination from — the tap path for "Move to…" / "Copy to…". */
export function TileChooser({
  mode,
  count,
  title,
  tiles,
  currentTileId,
  busy,
  onChoose,
  onCancel,
}: {
  mode: TransferMode
  count: number
  /** Overrides the default "Move 2 activities to…" heading. */
  title?: string
  tiles: readonly TileDto[]
  currentTileId: string
  busy: boolean
  onChoose: (tileId: string) => void
  onCancel: () => void
}) {
  const targets = tiles.filter((t) => t.id !== currentTileId)
  return (
    <section aria-label={`${mode === 'move' ? 'Move' : 'Copy'} to a tile`} className="rounded-md border border-line p-md">
      <div className="mb-sm flex items-center justify-between gap-md">
        <p className="text-note font-semibold text-ink">
          {title ?? `${mode === 'move' ? 'Move' : 'Copy'} ${describeActivityCount(count)} to…`}
        </p>
        <Button type="button" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      </div>
      {targets.length === 0 ? (
        <p className="text-caption text-ink-dim">There is no other tile to choose.</p>
      ) : (
        <TileButtons tiles={targets} disabled={busy} onPick={onChoose} />
      )}
    </section>
  )
}

function TileButtons({
  tiles,
  disabled,
  onPick,
  dropTarget,
  onDrop,
}: {
  tiles: readonly TileDto[]
  disabled: boolean
  onPick?: (tileId: string) => void
  /** Drag mode: tiles accept a dropped activity instead of a click. */
  dropTarget?: boolean
  onDrop?: (tileId: string, event: React.DragEvent) => void
}) {
  return (
    <ul className="flex flex-wrap gap-sm">
      {tiles.map((tile) => {
        const Icon = resolveIcon(tile.iconKey)
        return (
          <li key={tile.id}>
            <button
              type="button"
              disabled={disabled}
              onClick={() => onPick?.(tile.id)}
              onDragOver={dropTarget ? (event) => event.preventDefault() : undefined}
              onDrop={dropTarget ? (event) => onDrop?.(tile.id, event) : undefined}
              className={cn(
                'flex min-h-[44px] items-center gap-sm rounded-md border border-line bg-bg px-md text-note font-semibold text-ink',
                'transition-colors hover:border-ink disabled:cursor-not-allowed disabled:opacity-40',
              )}
            >
              <Icon aria-hidden="true" className="size-[16px] shrink-0" />
              <span className="max-w-[160px] truncate">{tile.label}</span>
            </button>
          </li>
        )
      })}
    </ul>
  )
}

/** Shown only while an activity is being dragged: drop it on a tile to move or copy it there. */
export function DropTargets({
  tiles,
  currentTileId,
  onDropOn,
  onDropOnMainRow,
}: {
  tiles: readonly TileDto[]
  currentTileId: string
  onDropOn: (tileId: string, event: React.DragEvent) => void
  /** Dropping here offers to make the activity a main tile. */
  onDropOnMainRow?: (event: React.DragEvent) => void
}) {
  const targets = tiles.filter((t) => t.id !== currentTileId)
  if (targets.length === 0 && !onDropOnMainRow) return null
  return (
    <section aria-label="Drop on a tile" className="flex flex-col gap-sm rounded-md border border-dashed border-ink-dim p-md">
      <p className="text-caption font-semibold text-ink-dim">Drop on a tile to move or copy it there</p>
      {onDropOnMainRow && (
        <div
          onDragOver={(event) => event.preventDefault()}
          onDrop={onDropOnMainRow}
          className="flex min-h-[44px] items-center justify-center rounded-md border border-line bg-bg px-md text-note font-semibold text-ink"
        >
          Main row — make it a main tile
        </div>
      )}
      <TileButtons tiles={targets} disabled={false} dropTarget onDrop={onDropOn} />
    </section>
  )
}

/** Asks whether making an activity a main tile moves it out of its tile or leaves a copy behind. */
export function MainTileChoice({
  count,
  busy,
  onMove,
  onCopy,
  onCancel,
}: {
  count: number
  busy: boolean
  onMove: () => void
  onCopy: () => void
  onCancel: () => void
}) {
  return (
    <section
      role="group"
      aria-label="Make a main tile"
      className="flex flex-col gap-sm rounded-md border border-line p-md"
    >
      <p className="text-note font-semibold text-ink">
        Make {describeActivityCount(count)} into main tile{count === 1 ? '' : 's'}? A main tile opens its form straight away.
      </p>
      <div className="flex items-center justify-end gap-sm">
        <Button type="button" variant="ghost" onClick={onCancel} disabled={busy}>
          Cancel
        </Button>
        <Button type="button" variant="outline" onClick={onCopy} disabled={busy}>
          Keep original (copy)
        </Button>
        <Button type="button" onClick={onMove} disabled={busy}>
          Move
        </Button>
      </div>
    </section>
  )
}

/** After a drop: ask whether it moves or copies. */
export function DropChoice({
  count,
  tileLabel,
  busy,
  onMove,
  onCopy,
  onCancel,
}: {
  count: number
  tileLabel: string
  busy: boolean
  onMove: () => void
  onCopy: () => void
  onCancel: () => void
}) {
  return (
    <section
      role="group"
      aria-label="Move or copy"
      className="flex flex-wrap items-center justify-between gap-md rounded-md border border-line p-md"
    >
      <p className="text-note font-semibold text-ink">
        {describeActivityCount(count)} to {tileLabel}:
      </p>
      <div className="flex items-center gap-sm">
        <Button type="button" variant="ghost" onClick={onCancel} disabled={busy}>
          Cancel
        </Button>
        <Button type="button" variant="outline" onClick={onCopy} disabled={busy}>
          Copy
        </Button>
        <Button type="button" onClick={onMove} disabled={busy}>
          Move
        </Button>
      </div>
    </section>
  )
}

/** The strip above a tile's activities: Select, Paste, and — while selecting — Copy / Move to / Copy to. */
export function TransferToolbar({
  selecting,
  selectedCount,
  pasteCount,
  busy,
  message,
  onToggleSelecting,
  onPaste,
  onCopy,
  onMoveTo,
  onCopyTo,
  onMakeMain,
}: {
  selecting: boolean
  selectedCount: number
  /** How many activities are on the copy buffer, 0 for none. */
  pasteCount: number
  busy: boolean
  message: string | null
  onToggleSelecting: () => void
  onPaste: () => void
  onCopy: () => void
  onMoveTo: () => void
  onCopyTo: () => void
  onMakeMain: () => void
}) {
  return (
    <div className="flex flex-col gap-sm">
      <div className="flex flex-wrap items-center gap-sm">
        <Button type="button" variant="outline" aria-pressed={selecting} onClick={onToggleSelecting}>
          {selecting ? 'Done selecting' : 'Select'}
        </Button>
        {pasteCount > 0 && (
          <Button type="button" variant="outline" disabled={busy} onClick={onPaste}>
            <ClipboardPaste aria-hidden="true" className="size-[14px]" />
            Paste {describeActivityCount(pasteCount)}
          </Button>
        )}
        {selecting && (
          <>
            <ToolbarAction icon={<Copy aria-hidden="true" className="size-[14px]" />} disabled={selectedCount === 0} onClick={onCopy}>
              Copy
            </ToolbarAction>
            <ToolbarAction icon={<MoveRight aria-hidden="true" className="size-[14px]" />} disabled={selectedCount === 0 || busy} onClick={onMoveTo}>
              Move to…
            </ToolbarAction>
            <ToolbarAction icon={<CornerDownRight aria-hidden="true" className="size-[14px]" />} disabled={selectedCount === 0 || busy} onClick={onCopyTo}>
              Copy to…
            </ToolbarAction>
            <ToolbarAction icon={<LayoutPanelTop aria-hidden="true" className="size-[14px]" />} disabled={selectedCount === 0 || busy} onClick={onMakeMain}>
              Main tile…
            </ToolbarAction>
            <span className="text-caption text-ink-dim">{selectedCount} selected</span>
          </>
        )}
      </div>
      {message && (
        <p role="status" className="text-caption font-medium text-ink">
          {message}
        </p>
      )}
    </div>
  )
}

function ToolbarAction({
  icon,
  disabled,
  onClick,
  children,
}: {
  icon: ReactNode
  disabled: boolean
  onClick: () => void
  children: ReactNode
}) {
  return (
    <Button type="button" variant="outline" disabled={disabled} onClick={onClick}>
      {icon}
      {children}
    </Button>
  )
}
