import type { ReactNode } from 'react'
import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import type { TileDto } from '@/api/tiles'
import * as Dialog from '@radix-ui/react-dialog'
import { MoveOrCopy } from '@/components/ui/MoveOrCopy'
import { InsertMarker, TileButtons, TileChooser, TransferToolbar } from './ActivityTransferUI'

/** These live in a dialog, which they name. */
const inDialog = (node: ReactNode) => renderToStaticMarkup(<Dialog.Root open>{node}</Dialog.Root>)

const noop = () => {}
const tile = (id: string, label: string): TileDto => ({ id, label, iconKey: 'sleep', sortOrder: 0, hidden: false, color: null })
const TILES = [tile('a', 'Sleep'), tile('b', 'Work'), tile('c', 'Food')]

function toolbar(over: Partial<Parameters<typeof TransferToolbar>[0]> = {}) {
  return renderToStaticMarkup(
    <TransferToolbar
      selecting={false}
      selectedCount={0}
      pasteCount={0}
      busy={false}
      message={null}
      onToggleSelecting={noop}
      onPaste={noop}
      onCopy={noop}
      onMoveTo={noop}
      onCopyTo={noop}
      onMakeMain={noop}
      {...over}
    />,
  )
}

describe('TransferToolbar', () => {
  it('offers Select, and Paste only when something is copied', () => {
    expect(toolbar()).toContain('Select')
    expect(toolbar()).not.toContain('Paste')
    expect(toolbar({ pasteCount: 2 })).toContain('Paste 2 activities')
    expect(toolbar({ pasteCount: 1 })).toContain('Paste 1 activity')
  })

  it('shows Copy / Move to / Copy to while selecting, disabled until something is ticked', () => {
    const html = toolbar({ selecting: true })
    expect(html).toContain('Move to…')
    expect(html).toContain('Copy to…')
    expect(html).toContain('0 selected')
    expect(html.match(/disabled=""/g)?.length).toBeGreaterThanOrEqual(3)
    expect(toolbar({ selecting: true, selectedCount: 2 })).toContain('2 selected')
  })

  it('announces the last outcome', () => {
    expect(toolbar({ message: 'Copied 1 activity to Work.' })).toMatch(/role="status"[^>]*>Copied 1 activity to Work\./)
  })
})

describe('TileChooser', () => {
  it('lists every tile except the one the activities are in', () => {
    const html = inDialog(<TileChooser title="Move 2 activities to…" tiles={TILES} currentTileId="a" busy={false} onChoose={noop} onCancel={noop} />)
    expect(html).toContain('Move 2 activities to…')
    expect(html).toContain('Work')
    expect(html).toContain('Food')
    expect(html).not.toContain('Sleep')
  })

  it('says so when there is nowhere to go', () => {
    const html = inDialog(<TileChooser title="Copy" tiles={[tile('a', 'Sleep')]} currentTileId="a" busy={false} onChoose={noop} onCancel={noop} />)
    expect(html).toContain('There is no other tile to choose.')
  })

  it('offers form tiles too, and says they become a list', () => {
    const html = renderToStaticMarkup(<TileButtons tiles={[{ ...tile('f', 'Oral Care'), direct: true }]} disabled={false} onPick={noop} />)
    expect(html).toContain('Oral Care')
    expect(html).toContain('will open a list with both')
    expect(renderToStaticMarkup(<TileButtons tiles={TILES} disabled={false} onPick={noop} />)).not.toContain('will open a list')
  })
})

describe('drag and drop', () => {
  it('asks whether something dropped moves or copies, with the log data only where it can come along', () => {
    const ask = (offerLog: boolean) => inDialog(<MoveOrCopy title="“Oral Care” to Work" busy={false} offerLog={offerLog} onAnswer={noop} onCancel={noop} />)
    expect(ask(false)).toContain('“Oral Care” to Work')
    expect(ask(false)).toMatch(/Cancel.*Copy.*Move/)
    expect(ask(false)).not.toContain('log data')
    expect(ask(true)).toContain('Include log data')
  })

  it('marks the gap before an item, and the one after the last', () => {
    const shown = (gap: number, index: number) =>
      renderToStaticMarkup(<InsertMarker drop={{ kind: 'insert', index: gap }} index={index} count={3} />) !== ''
    expect([0, 1, 2].filter((i) => shown(1, i))).toEqual([1])
    expect([0, 1, 2].filter((i) => shown(3, i))).toEqual([2])
    expect(renderToStaticMarkup(<InsertMarker drop={{ kind: 'into', id: 'a' }} index={0} count={3} />)).toBe('')
  })
})

describe('main tiles', () => {
  it('has a Main tile action while selecting', () => {
    expect(toolbar({ selecting: true, selectedCount: 1 })).toContain('Main tile…')
  })
})
