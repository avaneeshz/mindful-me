import type { ReactNode } from 'react'
import * as Dialog from '@radix-ui/react-dialog'
import { ClipboardPaste, Copy, CornerDownRight, LayoutPanelTop, MoveRight, SquareCheck } from 'lucide-react'
import type { TileDto } from '@/api/tiles'
import { Button } from '@/components/ui/button'
import { MoveOrCopy, PromptWindow } from '@/components/ui/MoveOrCopy'
import { MenuItem } from '@/components/ui/MenuItem'
import { describeActivityCount } from '@/domain/activityClipboard'
import type { RowDrop, TransferMode } from '@/domain/dropTargets'
import { resolveIcon } from '@/lib/iconRegistry'
import type { TransferItem, UseActivityTransferResult } from '@/state/useActivityTransfer'
import { cn } from '@/lib/utils'

const icon = 'size-[14px]'

/** "“Oral Care”" for one, "2 activities" for several. */
function describeItems(items: readonly TransferItem[]): string {
  return items.length === 1 ? `“${items[0]!.name}”` : describeActivityCount(items.length)
}

/** What is waiting for an answer: where to, or whether it moves or copies. */
export type TransferPrompt =
  | { kind: 'choose'; mode: TransferMode; items: TransferItem[]; currentTileId: string | null }
  | { kind: 'tile'; items: TransferItem[]; tileId: string }
  | { kind: 'mainRow'; items: TransferItem[]; index?: number }

/**
 * The one question every way of moving an activity ends in — a drop, a menu, the toolbar. It is a
 * window of its own, so it looks and works the same wherever the activity came from.
 */
export function TransferPromptDialog({
  prompt,
  transfer,
  onClose,
}: {
  prompt: TransferPrompt | null
  transfer: Pick<UseActivityTransferResult, 'tiles' | 'busy' | 'send' | 'sendToMainRow'>
  /** `sent` is false when it was cancelled. */
  onClose: (sent: boolean) => void
}) {
  const answer = (mode: TransferMode) => {
    if (!prompt) return
    onClose(true)
    if (prompt.kind === 'tile') void transfer.send(prompt.items, prompt.tileId, mode)
    if (prompt.kind === 'mainRow') void transfer.sendToMainRow(prompt.items, mode, prompt.index)
  }
  const target = prompt?.kind === 'tile' ? transfer.tiles.find((t) => t.id === prompt.tileId) : undefined
  return (
    <PromptWindow open={prompt !== null} onCancel={() => onClose(false)}>
        {prompt?.kind === 'choose' && (
          <TileChooser
            title={`${prompt.mode === 'move' ? 'Move' : 'Copy'} ${describeItems(prompt.items)} to…`}
            tiles={transfer.tiles}
            currentTileId={prompt.currentTileId}
            busy={transfer.busy}
            onChoose={(tileId) => {
              onClose(true)
              void transfer.send(prompt.items, tileId, prompt.mode)
            }}
            onCancel={() => onClose(false)}
          />
        )}
        {prompt?.kind === 'tile' && (
          <MoveOrCopy
            title={`${describeItems(prompt.items)} to ${target?.label ?? 'that tile'}`}
            note={
              target?.direct
                ? `${target.label} opens a form now. It will open a list with both.`
                : 'A move takes its logged history along. A copy starts without any.'
            }
            busy={transfer.busy}
            onAnswer={answer}
            onCancel={() => onClose(false)}
          />
        )}
        {prompt?.kind === 'mainRow' && (
          <MoveOrCopy
            title={`Make ${describeItems(prompt.items)} ${prompt.items.length === 1 ? 'a main tile' : 'main tiles'}`}
            note="A main tile opens its form straight away. A copy leaves the original where it is, without its logged history."
            busy={transfer.busy}
            onAnswer={answer}
            onCancel={() => onClose(false)}
          />
        )}
    </PromptWindow>
  )
}

/** The tiles to choose a destination from. Lives in a dialog, which it names. */
export function TileChooser({
  title,
  tiles,
  currentTileId,
  busy,
  onChoose,
  onCancel,
}: {
  title: string
  tiles: readonly TileDto[]
  currentTileId: string | null
  busy: boolean
  onChoose: (tileId: string) => void
  onCancel: () => void
}) {
  return (
    <>
      <div className="flex items-center justify-between gap-md">
        <Dialog.Title className="text-h1-sm font-semibold text-ink">{title}</Dialog.Title>
        <Button type="button" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      </div>
      <TileButtons tiles={tiles.filter((t) => t.id !== currentTileId)} disabled={busy} onPick={onChoose} />
    </>
  )
}

export function TileButtons({
  tiles,
  disabled,
  onPick,
}: {
  tiles: readonly TileDto[]
  disabled: boolean
  onPick: (tileId: string) => void
}) {
  if (tiles.length === 0) return <p className="text-caption text-ink-dim">There is no other tile to choose.</p>
  return (
    <>
      <ul className="flex flex-wrap gap-sm">
        {tiles.map((tile) => {
          const Icon = resolveIcon(tile.iconKey)
          return (
            <li key={tile.id}>
              <button
                type="button"
                disabled={disabled}
                onClick={() => onPick(tile.id)}
                className={cn(
                  'flex min-h-[44px] items-center gap-sm rounded-md border border-line bg-bg px-md text-note font-semibold text-ink',
                  'transition-colors hover:border-ink disabled:cursor-not-allowed disabled:opacity-40',
                )}
              >
                <Icon aria-hidden="true" className="size-[16px] shrink-0" />
                <span className="max-w-[160px] truncate">{tile.label}</span>
                {tile.direct && <span className="font-medium text-ink-dim">Form</span>}
              </button>
            </li>
          )
        })}
      </ul>
      {tiles.some((t) => t.direct) && <p className="text-caption text-ink-dim">A tile marked Form will open a list with both.</p>}
    </>
  )
}

/** The line that shows which gap a dragged item will land in. The parent must be `relative`. */
export function InsertMarker({ drop, index, count, gap = 8 }: { drop: RowDrop | null; index: number; count: number; gap?: number }) {
  if (drop?.kind !== 'insert') return null
  const before = drop.index === index
  const after = index === count - 1 && drop.index === count
  if (!before && !after) return null
  const offset = -(gap / 2 + 1.5)
  return (
    <span
      aria-hidden="true"
      data-insert-marker=""
      className="pointer-events-none absolute inset-y-0 z-20 w-[3px] rounded-full bg-ink"
      style={before ? { left: offset } : { right: offset }}
    />
  )
}

/** The menu of an activity in a tile's list. */
export function ActivityMenuItems({
  count,
  onCopy,
  onMoveTo,
  onCopyTo,
  onMakeMain,
  onSelect,
}: {
  /** How many activities it acts on. */
  count: number
  onCopy: () => void
  onMoveTo: () => void
  onCopyTo: () => void
  /** Absent for an activity that is a main tile already. */
  onMakeMain?: () => void
  onSelect?: () => void
}) {
  const suffix = count > 1 ? ` ${describeActivityCount(count)}` : ''
  return (
    <>
      <MenuItem icon={<Copy aria-hidden="true" className={icon} />} onSelect={onCopy}>
        Copy{suffix}
      </MenuItem>
      <MenuItem icon={<MoveRight aria-hidden="true" className={icon} />} onSelect={onMoveTo}>
        Move{suffix} to…
      </MenuItem>
      <MenuItem icon={<CornerDownRight aria-hidden="true" className={icon} />} onSelect={onCopyTo}>
        Copy{suffix} to…
      </MenuItem>
      {onMakeMain && (
        <MenuItem icon={<LayoutPanelTop aria-hidden="true" className={icon} />} onSelect={onMakeMain}>
          {count > 1 ? 'Make main tiles…' : 'Make a main tile…'}
        </MenuItem>
      )}
      {onSelect && (
        <MenuItem icon={<SquareCheck aria-hidden="true" className={icon} />} onSelect={onSelect}>
          Select
        </MenuItem>
      )}
    </>
  )
}

/** The menu of a tile on the main row: a form tile can travel; every tile can be pasted into. */
export function MainTileMenuItems({
  tile,
  index,
  transfer,
  onPrompt,
  onDone,
}: {
  tile: Pick<TileDto, 'id' | 'label'>
  /** Its place on the row: a paste onto the row lands right after it. */
  index: number
  transfer: UseActivityTransferResult
  onPrompt: (prompt: TransferPrompt) => void
  /** Closes the menu. */
  onDone: () => void
}) {
  const item = transfer.mainTileItem(tile.id)
  const pasteCount = transfer.clipboard?.ids.length ?? 0
  const act = (action: () => void) => () => {
    onDone()
    action()
  }
  return (
    <>
      {item && (
        <>
          <MenuItem icon={<Copy aria-hidden="true" className={icon} />} onSelect={act(() => transfer.copy([item]))}>
            Copy
          </MenuItem>
          <MenuItem
            icon={<MoveRight aria-hidden="true" className={icon} />}
            onSelect={act(() => onPrompt({ kind: 'choose', mode: 'move', items: [item], currentTileId: tile.id }))}
          >
            Move into a tile…
          </MenuItem>
          <MenuItem
            icon={<CornerDownRight aria-hidden="true" className={icon} />}
            onSelect={act(() => onPrompt({ kind: 'choose', mode: 'copy', items: [item], currentTileId: tile.id }))}
          >
            Copy into a tile…
          </MenuItem>
        </>
      )}
      {pasteCount > 0 && (
        <>
          <MenuItem icon={<ClipboardPaste aria-hidden="true" className={icon} />} onSelect={act(() => void transfer.paste(tile.id))}>
            Paste {describeActivityCount(pasteCount)} into {tile.label}
          </MenuItem>
          <MenuItem icon={<LayoutPanelTop aria-hidden="true" className={icon} />} onSelect={act(() => void transfer.pasteAsMainTiles(index + 1))}>
            Paste as {pasteCount === 1 ? 'a main tile' : 'main tiles'}
          </MenuItem>
        </>
      )}
      {!item && pasteCount === 0 && (
        <p className="p-sm text-caption text-ink-dim">Copy an activity first, then paste it here. Open the tile to copy one.</p>
      )}
    </>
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
