import { useRef, useState } from 'react'
import { LayoutPanelTop } from 'lucide-react'
import * as Dialog from '@radix-ui/react-dialog'
import { Button } from '@/components/ui/button'
import { boxesOf } from '@/components/ui/boxes'
import { DestinationChooser, PromptWindow, type Destination } from '@/components/ui/PromptWindow'
import { rowDropAt, orderAfterInsert, type Point, type RowDrop, type TransferMode } from '@/domain/dropTargets'
import { describeItems } from '@/domain/transferWords'
import { resolveIcon } from '@/lib/iconRegistry'
import { SubtypeDestination } from '@/components/editor/SubtypeDestination'
import type { ActivityPlace } from '@/domain/pickerHierarchy'
import type { TransferItem, UseActivityTransferResult } from '@/state/useActivityTransfer'

/** Marks a tile on the main row; its value is the tile's id. */
export const MAIN_TILE_ATTR = 'data-main-tile'
const MAIN_ROW = 'main-row'

type Prompt =
  | { kind: 'choose'; mode: TransferMode; items: TransferItem[]; fromTileId: string }
  /** A subtype can go to any tile or activity, so its chooser looks inside them. */
  | { kind: 'place'; mode: TransferMode; items: TransferItem[]; from: ActivityPlace }
  /** The destination opens a form and would become a list: the one thing that is asked first. */
  | { kind: 'list'; tileId: string; what: string; go: () => void }

/**
 * The main row as a destination: onto a tile (the activity joins it) or into a gap (it becomes a form
 * tile there; a form tile just changes place). Shared by drags that start on the row, drags that come
 * out of a tile's window, the menus and the shortcuts. Render `prompts` once.
 */
export function useMainRow(transfer: UseActivityTransferResult) {
  const rowRef = useRef<HTMLDivElement>(null)
  /** What letting go now would do — for highlighting. */
  const [drop, setDrop] = useState<RowDrop | null>(null)
  const [prompt, setPrompt] = useState<Prompt | null>(null)
  const names = (items: readonly TransferItem[]) =>
    describeItems(
      items.map((item) => item.name),
      transfer.nounFor(items.map((item) => item.id)),
    )

  /**
   * `ownTileId` is the tile the items come from: dropping back on it does nothing. `canEnter` is false
   * for a list tile, which can only change places.
   */
  function over(point: Point, ownTileId: string | null, canEnter = true): RowDrop | null {
    const found = rowDropAt(point, boxesOf(rowRef.current, MAIN_TILE_ATTR), () => canEnter)
    const next = found?.kind === 'into' && found.id === ownTileId ? null : found
    setDrop(next)
    return next
  }

  function reorder(tileIds: readonly string[], index: number): void {
    const order = transfer.tiles.map((t) => t.id)
    const moved = transfer.tiles.filter((t) => tileIds.includes(t.id)).map((t) => t.label)
    void transfer.reorderTiles(orderAfterInsert(order, tileIds, index), moved)
  }

  /** Does it, asking first when `tileId` opens a form. */
  function into(tileId: string, what: string, go: () => void): void {
    if (transfer.tiles.find((t) => t.id === tileId)?.direct) setPrompt({ kind: 'list', tileId, what, go })
    else go()
  }

  /** Let go of a drag. */
  function release(items: TransferItem[], at: RowDrop | null, copy: boolean): void {
    setDrop(null)
    if (!at || items.length === 0) return
    const mode: TransferMode = copy ? 'copy' : 'move'
    if (at.kind === 'into') into(at.id, names(items), () => void transfer.send(items, { tileId: at.id }, mode))
    else if (!copy && items.every((item) => item.mainTileId)) {
      reorder(
        items.map((item) => item.mainTileId!),
        at.index,
      )
    } else void transfer.sendToMainRow(items, mode, at.index)
  }

  /** Paste with this tile as the place: into its list — or, for a form tile that was itself copied, right after it. */
  function pasteInto(tileId: string): void {
    const ids = transfer.clipboard?.ids
    if (!ids) return
    if (ids.length === 1 && transfer.mainTileItem(tileId)?.id === ids[0]) {
      void transfer.pasteAsMainTiles(transfer.tiles.findIndex((t) => t.id === tileId) + 1)
      return
    }
    into(
      tileId,
      describeItems(
        ids.map(() => undefined),
        transfer.nounFor(ids),
      ),
      () => void transfer.paste({ tileId }),
    )
  }

  const destinations = (from: Extract<Prompt, { kind: 'choose' }>): Destination[] => [
    // A form tile is on the main row already: only a copy of it can go there.
    ...(from.mode === 'copy' || from.items.some((item) => !item.mainTileId)
      ? [{ id: MAIN_ROW, label: 'Main row', hint: 'As its own tile', icon: <LayoutPanelTop aria-hidden="true" className="size-[16px] shrink-0" /> }]
      : []),
    ...transfer.tiles
      .filter((t) => t.id !== from.fromTileId)
      .map((t) => {
        const Icon = resolveIcon(t.iconKey)
        return { id: t.id, label: t.label, hint: t.direct ? 'Form' : undefined, icon: <Icon aria-hidden="true" className="size-[16px] shrink-0" /> }
      }),
  ]

  const close = () => setPrompt(null)
  const target = prompt?.kind === 'list' ? transfer.tiles.find((t) => t.id === prompt.tileId) : undefined
  const prompts = (
    <PromptWindow open={prompt !== null} onCancel={close}>
      {prompt?.kind === 'choose' && (
        <DestinationChooser
          title={`${prompt.mode === 'move' ? 'Move' : 'Copy'} ${names(prompt.items)} to…`}
          destinations={destinations(prompt)}
          note={transfer.tiles.some((t) => t.direct && t.id !== prompt.fromTileId) ? 'A tile marked Form will open a list with both.' : undefined}
          onChoose={(id) => {
            close()
            if (id === MAIN_ROW) void transfer.sendToMainRow(prompt.items, prompt.mode)
            else void transfer.send(prompt.items, { tileId: id }, prompt.mode)
          }}
          onCancel={close}
        />
      )}
      {prompt?.kind === 'place' && (
        <SubtypeDestination
          title={`${prompt.mode === 'move' ? 'Move' : 'Copy'} ${names(prompt.items)} to…`}
          mode={prompt.mode}
          movingIds={prompt.items.map((item) => item.id)}
          from={prompt.from}
          tiles={transfer.tiles}
          rows={transfer.rows}
          onMainRow={() => {
            close()
            void transfer.sendToMainRow(prompt.items, prompt.mode)
          }}
          onPlace={(place) => {
            close()
            void transfer.send(prompt.items, place, prompt.mode)
          }}
          onCancel={close}
        />
      )}
      {prompt?.kind === 'list' && (
        <>
          <Dialog.Title className="text-h1-sm font-semibold text-ink">Turn {target?.label ?? 'this tile'} into a list?</Dialog.Title>
          <p className="text-body text-ink-dim">
            It opens a form now. It will open a list instead, with {target?.label ?? 'its activity'} and {prompt.what} in it.
          </p>
          <div className="flex flex-wrap items-center justify-end gap-sm">
            <Button type="button" variant="ghost" onClick={close}>
              Cancel
            </Button>
            <Button
              type="button"
              onClick={() => {
                close()
                prompt.go()
              }}
            >
              Make it a list
            </Button>
          </div>
        </>
      )}
    </PromptWindow>
  )

  return {
    rowRef,
    drop,
    clearDrop: () => setDrop(null),
    over,
    release,
    reorder,
    pasteInto,
    choose: (mode: TransferMode, items: TransferItem[], fromTileId: string) => setPrompt({ kind: 'choose', mode, items, fromTileId }),
    chooseForSubtypes: (mode: TransferMode, items: TransferItem[], from: ActivityPlace) => setPrompt({ kind: 'place', mode, items, from }),
    prompts,
  }
}

export type MainRow = ReturnType<typeof useMainRow>
