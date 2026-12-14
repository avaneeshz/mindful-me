import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import type { TileDto } from '@/api/tiles'
import { DropChoice, DropTargets, TileChooser, TransferToolbar } from './ActivityTransferUI'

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
    const html = renderToStaticMarkup(
      <TileChooser mode="move" count={2} tiles={TILES} currentTileId="a" busy={false} onChoose={noop} onCancel={noop} />,
    )
    expect(html).toContain('Move 2 activities to…')
    expect(html).toContain('Work')
    expect(html).toContain('Food')
    expect(html).not.toContain('Sleep')
  })

  it('says so when there is nowhere to go', () => {
    const html = renderToStaticMarkup(
      <TileChooser mode="copy" count={1} tiles={[tile('a', 'Sleep')]} currentTileId="a" busy={false} onChoose={noop} onCancel={noop} />,
    )
    expect(html).toContain('There is no other tile to choose.')
  })
})

describe('drag and drop', () => {
  it('shows drop targets for the other tiles only', () => {
    const html = renderToStaticMarkup(<DropTargets tiles={TILES} currentTileId="b" onDropOn={noop} />)
    expect(html).toContain('Drop on a tile to move or copy it there')
    expect(html).toContain('Sleep')
    expect(html).not.toContain('>Work<')
  })

  it('asks whether a dropped activity moves or copies', () => {
    const html = renderToStaticMarkup(
      <DropChoice count={1} tileLabel="Work" busy={false} onMove={noop} onCopy={noop} onCancel={noop} />,
    )
    expect(html).toContain('1 activity to Work')
    expect(html).toContain('Move')
    expect(html).toContain('Copy')
  })
})
