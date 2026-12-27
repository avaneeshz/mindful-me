import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import * as Dialog from '@radix-ui/react-dialog'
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

describe('InsertMarker', () => {
  it('marks the gap before an item, and the one after the last', () => {
    const shown = (at: number | null) => [0, 1, 2].filter((i) => renderToStaticMarkup(<InsertMarker at={at} index={i} count={3} />) !== '')
    expect(shown(1)).toEqual([1])
    expect(shown(3)).toEqual([2])
    expect(shown(null)).toEqual([])
  })
})
