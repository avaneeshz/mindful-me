import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import * as Dialog from '@radix-ui/react-dialog'
import { SubtypeDestination } from '@/components/editor/SubtypeDestination'
import type { ActivityPlace, ActivityRow } from '@/domain/pickerHierarchy'
import { InsertMarker } from './InsertMarker'
import { DestinationChooser } from './PromptWindow'
import { SpaceMenu, TransferMenu } from './TransferMenu'

const noop = () => {}
/** Each row of a menu as "Label" or "Label (off)". */
const rows = (html: string) =>
  [...html.matchAll(/<button([^>]*)>(.*?)<\/button>/g)].map(([, attrs, inner]) => {
    const text = inner!.replace(/<svg.*?<\/svg>/g, '').replace(/<[^>]+>/g, ' ').trim().replace(/\s+/g, ' ')
    return attrs!.includes('disabled=""') ? `${text} (off)` : text
  })

describe('TransferMenu', () => {
  it('always has the same four actions in the same order', () => {
    const all = <TransferMenu onCopy={noop} onPaste={noop} onMoveTo={noop} onCopyTo={noop} onDone={noop} pasting="1 button" />
    expect(rows(renderToStaticMarkup(all))).toEqual(['Copy', 'Paste 1 button', 'Move to…', 'Copy to…'])
    expect(rows(renderToStaticMarkup(<TransferMenu onDone={noop} pasting="0 buttons" selection="2 tiles" />))).toEqual([
      'Copy (off)',
      'Paste (off)',
      'Move to… (off)',
      'Copy to… (off)',
    ])
  })
  it('says what a selection is, and why something is greyed out', () => {
    const html = renderToStaticMarkup(<TransferMenu onCopy={noop} onMoveTo={noop} selection="3 buttons" note="Open the tile." onDone={noop} />)
    expect(rows(html).slice(0, 3)).toEqual(['Copy 3 buttons', 'Paste (off)', 'Move to… 3 buttons'])
    expect(html).toContain('Open the tile.')
  })
  it('puts what only some items have after the four', () => {
    const extra = [{ label: 'Paste with log data', icon: null, onSelect: noop }]
    expect(rows(renderToStaticMarkup(<TransferMenu extra={extra} onDone={noop} />)).at(-1)).toBe('Paste with log data')
  })
})

describe('SpaceMenu', () => {
  it('pastes, or shows that there is nothing to paste', () => {
    expect(rows(renderToStaticMarkup(<SpaceMenu onPaste={noop} pasting="2 activities" onDone={noop} />))).toEqual(['Paste here 2 activities'])
    expect(rows(renderToStaticMarkup(<SpaceMenu pasting="0 activities" onDone={noop} />))).toEqual(['Paste here (off)'])
  })
})

describe('DestinationChooser', () => {
  const chooser = (destinations: Parameters<typeof DestinationChooser>[0]['destinations']) =>
    renderToStaticMarkup(
      <Dialog.Root open>
        <DestinationChooser title="Move Oral Care to…" destinations={destinations} onChoose={noop} onCancel={noop} />
      </Dialog.Root>,
    )
  it('lists the places, with what is special about one', () => {
    expect(rows(chooser([{ id: 'a', label: 'Work' }, { id: 'b', label: 'Bath', hint: 'Form' }]))).toEqual(['Cancel', 'Work', 'Bath Form'])
  })
  it('says so when there is nowhere to go', () => {
    expect(chooser([])).toContain('There is nowhere else to put it.')
  })
})

describe('SubtypeDestination', () => {
  const activity = (id: string, name: string, at: { tileId?: string; parentId?: string }): ActivityRow => ({
    id, name, tileId: at.tileId ?? null, parentId: at.parentId ?? null, iconKey: null, hidden: false, sortOrder: 0, disappearMode: 'manual', disappearLimit: null,
  })
  const tile = { id: 'food', label: 'Food', iconKey: 'circle', hidden: false, sortOrder: 0 }
  const all = [activity('meal', 'Meal', { tileId: 'food' }), activity('lunch', 'Lunch', { parentId: 'meal' })]
  const chooser = (from: ActivityPlace, mode: 'move' | 'copy' = 'move', tiles = [tile]) =>
    rows(
      renderToStaticMarkup(
        <Dialog.Root open>
          <SubtypeDestination title="Move Lunch to…" mode={mode} movingIds={['lunch']} from={from} tiles={tiles} rows={all} onMainRow={noop} onPlace={noop} onCancel={noop} />
        </Dialog.Root>,
      ),
    )
  it('starts in the tile the subtype is in: the tile itself, or one of its activities', () => {
    expect(chooser({ parentId: 'meal' })).toEqual(['Cancel', 'All tiles', 'Put it in Food', 'Meal'])
  })
  it('does not offer a move to where it already is, but does offer a copy', () => {
    expect(chooser({ tileId: 'food' })).toContain('It is in Food now (off)')
    expect(chooser({ tileId: 'food' }, 'copy')).toContain('Put it in Food')
  })
  it('shows the main row and all tiles when its tile is hidden', () => {
    expect(chooser({ parentId: 'meal' }, 'move', [{ ...tile, id: 'work', label: 'Work' }])).toEqual(['Cancel', 'Main row As its own tile', 'Work'])
  })
})

describe('InsertMarker', () => {
  it('marks the gap before an item, and the one after the last', () => {
    const shown = (at: number | null) => [0, 1, 2].filter((i) => renderToStaticMarkup(<InsertMarker at={at} index={i} count={3} />) !== '')
    expect(shown(1)).toEqual([1])
    expect(shown(3)).toEqual([2])
    expect(shown(null)).toEqual([])
  })
})
